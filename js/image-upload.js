/*!
 * image-upload.js
 * ---------------------------------------------------------------
 * معالجة صورة الصنف اللي صاحب المحل بيصوّرها بموبايله قبل رفعها.
 *
 * اللي بيعمله:
 *   1) بيقرأ اتجاه الصورة من EXIF (عشان صور البورتريه متطلعش نايمة).
 *   2) بيقص (مربع أو 4:3) — مركز الصورة افتراضيًا، أو المقص اللي المستخدم عمله.
 *   3) بيصغّر أطول ضلع لـ 800 بكسل.
 *   4) بيضغط WebP، ولو المتصفح مش بيعمل WebP بيروح JPEG.
 *   5) بينزّل الجودة (وبعدها الأبعاد) لحد ما الحجم يبقى تحت 80 كيلو تقريبًا.
 *
 * مفيش رفع ولا Supabase هنا — بس تجهيز الصورة.
 *
 * الاستخدام في الصفحة:
 *   <script src="js/image-upload.js"></script>
 *
 *   var res = await ImageUpload.processImage(file, { aspect: 'square' });
 *   // res.blob          -> الملف الجاهز للرفع
 *   // res.bytes         -> حجمه بعد الضغط
 *   // res.originalBytes -> حجم الصورة الأصلية
 *   // ImageUpload.describeChange(res) -> «اتضغطت من 2.4 ميجا لـ 78 كيلو»
 *
 *   // لو الصفحة فيها واجهة قص، خد المقص من هنا وابعته تاني:
 *   var rect = ImageUpload.getCropRect(w, h, '4:3'); // {x,y,width,height} بنسب 0..1
 *   var res2 = await ImageUpload.processImage(file, { crop: rect });
 * ---------------------------------------------------------------
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api; // للاختبار في Node (الدوال اللي مش محتاجة DOM بس)
  }
  if (root) {
    root.ImageUpload = api; // للمتصفح
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ============================================================
   * 0) إعدادات افتراضية
   * ============================================================ */

  var DEFAULTS = {
    aspect: 'square',        // 'square' | '4:3' | 'free' | رقم (نسبة العرض/الطول)
    crop: null,              // { x, y, width, height } بنسب 0..1 من الصورة بعد تعديل اتجاهها
    maxEdge: 800,            // أطول ضلع في الصورة النهائية
    targetBytes: 80 * 1024,  // 80 كيلو
    quality: 0.82,           // جودة البداية
    minQuality: 0.45,        // أقل جودة نقبلها قبل ما نصغّر الأبعاد
    qualityStep: 0.08,       // مقدار التنزيل في كل محاولة
    maxShrinkPasses: 3       // كام مرة نصغّر الأبعاد لو لسه فوق الهدف
  };

  var ASPECTS = {
    square: 1,
    '4:3': 4 / 3,
    '3:4': 3 / 4,
    '16:9': 16 / 9,
    free: null
  };

  /* ============================================================
   * 1) أدوات صغيرة
   * ============================================================ */

  /** قراءة بايتات الملف كـ ArrayBuffer (بـ fallback للمتصفحات القديمة) */
  function readArrayBuffer(blob) {
    if (blob.arrayBuffer) return blob.arrayBuffer();
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        resolve(reader.result);
      };
      reader.onerror = function () {
        reject(new Error('مش قادر يقرأ الملف'));
      };
      reader.readAsArrayBuffer(blob);
    });
  }

  /** تحويل data URL لـ Blob (للمتصفحات اللي مفيهاش toBlob) */
  function dataUrlToBlob(dataUrl) {
    var parts = dataUrl.split(',');
    var mime = parts[0].match(/:(.*?);/)[1];
    var bin = atob(parts[1]);
    var arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }

  /** تنسيق الحجم بالعربي: 900 بايت / 78 كيلو / 2.4 ميجا */
  function formatBytes(bytes) {
    if (!bytes && bytes !== 0) return '';
    if (bytes < 1024) return Math.round(bytes) + ' بايت';
    if (bytes < 1024 * 1024) {
      var kb = bytes / 1024;
      return (kb < 10 ? kb.toFixed(1) : Math.round(kb)) + ' كيلو';
    }
    var mb = bytes / (1024 * 1024);
    return (mb < 10 ? mb.toFixed(1) : Math.round(mb)) + ' ميجا';
  }

  /** جملة جاهزة للعرض: «اتضغطت من 2.4 ميجا لـ 78 كيلو» */
  function describeChange(result) {
    if (!result) return '';
    return 'اتضغطت من ' + formatBytes(result.originalBytes) + ' لـ ' + formatBytes(result.bytes);
  }

  function clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
  }

  /* ============================================================
   * 2) قراءة EXIF: اتجاه الصورة + أبعادها الأصلية
   *    محتاجين الأبعاد الأصلية عشان نعرف هل المتصفح لفّ الصورة
   *    لوحده ولا لأ (عشان منلفّهاش مرتين).
   * ============================================================ */

  function readAscii(view, offset, length) {
    var s = '';
    for (var i = 0; i < length; i++) {
      if (offset + i >= view.byteLength) break;
      s += String.fromCharCode(view.getUint8(offset + i));
    }
    return s;
  }

  // مقاطع SOF فيها أبعاد الصورة (C0..C3, C5..C7, C9..CB, CD..CF)
  function isSofMarker(m) {
    return (
      (m >= 0xC0 && m <= 0xC3) ||
      (m >= 0xC5 && m <= 0xC7) ||
      (m >= 0xC9 && m <= 0xCB) ||
      (m >= 0xCD && m <= 0xCF)
    );
  }

  function parseApp1(view, start, end) {
    if (end - start < 14) return null;
    if (readAscii(view, start, 4) !== 'Exif') return null;

    var tiff = start + 6;
    var bom = view.getUint16(tiff, false);
    var little;
    if (bom === 0x4949) little = true;
    else if (bom === 0x4D4D) little = false;
    else return null;

    if (view.getUint16(tiff + 2, little) !== 0x002A) return null;

    var ifd = tiff + view.getUint32(tiff + 4, little);
    if (ifd + 2 > end) return null;

    var count = view.getUint16(ifd, little);
    var orientation = 1;
    for (var i = 0; i < count; i++) {
      var entry = ifd + 2 + i * 12;
      if (entry + 12 > end) break;
      if (view.getUint16(entry, little) === 0x0112) {
        var v = view.getUint16(entry + 8, little);
        if (v >= 1 && v <= 8) orientation = v;
        break;
      }
    }
    return { orientation: orientation };
  }

  /**
   * بيقرأ اتجاه EXIF وأبعاد الصورة المخزّنة (قبل أي لف).
   * بيرجّع { orientation, width, height } أو null لو مش JPEG.
   */
  function readJpegExif(buffer) {
    var view = new DataView(buffer);
    if (view.byteLength < 4) return null;
    if (view.getUint16(0, false) !== 0xFFD8) return null; // مش JPEG

    var out = { orientation: 1, width: 0, height: 0 };
    var offset = 2;
    var len = view.byteLength;

    while (offset + 4 <= len) {
      if (view.getUint8(offset) !== 0xFF) {
        offset++;
        continue;
      }
      var marker = view.getUint8(offset + 1);
      if (marker === 0xFF) {
        offset++;
        continue;
      }
      // مقاطع من غير طول
      if (marker === 0xD8 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) {
        offset += 2;
        continue;
      }
      // نهاية الهيدر / بداية الصورة المضغوطة
      if (marker === 0xD9 || marker === 0xDA) break;

      var segLen = view.getUint16(offset + 2, false);
      if (segLen < 2) break;

      if (marker === 0xE1) {
        var app1 = parseApp1(view, offset + 4, offset + 2 + segLen);
        if (app1) out.orientation = app1.orientation;
      }
      if (isSofMarker(marker) && offset + 9 <= len) {
        out.height = view.getUint16(offset + 5, false);
        out.width = view.getUint16(offset + 7, false);
      }
      offset += 2 + segLen;
    }
    return out;
  }

  /* ============================================================
   * 3) فك تشفير الصورة + معرفة مين بيلف الصورة
   * ============================================================ */

  function decodeWithImg(blob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob);
      var img = new Image();
      var done = false;

      function finish() {
        if (done) return;
        done = true;
        resolve({
          source: img,
          width: img.naturalWidth,
          height: img.naturalHeight,
          mode: 'img'
        });
      }

      img.onload = function () {
        if (img.decode) {
          img.decode().then(finish).catch(finish);
        } else {
          finish();
        }
      };
      img.onerror = function () {
        if (done) return;
        done = true;
        URL.revokeObjectURL(url);
        reject(new Error('الصورة مش قابلة للقراءة في المتصفح ده'));
      };
      img.src = url;
    });
  }

  function decodeImage(blob) {
    if (typeof createImageBitmap === 'function') {
      // 'none' معناها: متلفّش الصورة، أنا هلفّها بنفسي من EXIF.
      // بعض المتصفحات بترمي خطأ على القيمة دي، وبعضها بيتجاهلها ويلف
      // برضه — وده اللي فحص الاتجاه اللي تحت بيتأكد منه.
      var attempt;
      try {
        attempt = createImageBitmap(blob, { imageOrientation: 'none' });
      } catch (e) {
        attempt = null;
      }
      if (!attempt) {
        return createImageBitmap(blob).then(function (bmp) {
          return { source: bmp, width: bmp.width, height: bmp.height, mode: 'bitmap-default' };
        });
      }
      return attempt.then(
        function (bmp) {
          return { source: bmp, width: bmp.width, height: bmp.height, mode: 'bitmap-none' };
        },
        function () {
          return createImageBitmap(blob).then(
            function (bmp) {
              return { source: bmp, width: bmp.width, height: bmp.height, mode: 'bitmap-default' };
            },
            function () {
              return decodeWithImg(blob); // آخر محاولة: <img>
            }
          );
        }
      );
    }
    return decodeWithImg(blob);
  }

  /*
   * صورة اختبار 2×1 (أحمر|أزرق) مكتوب في EXIF إنها محتاجة لف 90 درجة.
   * لو المتصفح بيرجّعها 1×2 يبقى هو بيلف الصور لوحده،
   * ولو رجّعها 2×1 يبقى إحنا اللي نلفّها.
   * من غير الفحص ده، صورة EXIF 3 (مقلوبة 180) بتتلف مرتين وتطلع مقلوبة.
   */
  var ORIENTATION_PROBE =
    '/9j/4AAQSkZJRgABAQAAAQABAAD/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDAAIBAQEBAQIBAQECAgIC' +
    'AgQDAgICAgUEBAMEBgUGBgYFBgYGBwkIBgcJBwYGCAsICQoKCgoKBggLDAsKDAkKCgr/2wBDAQICAgICAgUDAwUKBwYHCgoKCgoK' +
    'CgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgr/wAARCAABAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEB' +
    'AQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAk' +
    'M2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKj' +
    'pKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAA' +
    'AAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl' +
    '8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmq' +
    'srO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD8iviD/wAj9rn/AGGLn/0a' +
    '1FFFf7pcCf8AJD5X/wBg1D/01E+Q4z/5LDMf+v8AW/8ATkj/2Q==';

  var orientationProbePromise = null;

  /**
   * بيرجّع Promise<true|false|null>:
   *   true  = المتصفح بيرجّع الصورة ملفوفة لوحده
   *   false = المتصفح بيسيبها زي ما هي (احنا نلفّها)
   *   null  = مش عارفين (مفيش createImageBitmap مثلًا)
   * النتيجة بتتخزن، الفحص بيحصل مرة واحدة في عمر الصفحة.
   */
  function probeBrowserOrientation() {
    if (orientationProbePromise) return orientationProbePromise;

    orientationProbePromise = new Promise(function (resolve) {
      if (typeof createImageBitmap !== 'function' || typeof atob !== 'function') {
        resolve(null);
        return;
      }
      try {
        var bin = atob(ORIENTATION_PROBE);
        var arr = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        var blob = new Blob([arr], { type: 'image/jpeg' });

        var p;
        try {
          p = createImageBitmap(blob, { imageOrientation: 'none' });
        } catch (e) {
          p = createImageBitmap(blob);
        }
        p.then(function (bmp) {
          // المخزّنة 2×1. لو رجعت 1×2 يبقى المتصفح لفّها.
          resolve(bmp.width === 1 && bmp.height === 2);
        }).catch(function () {
          resolve(null);
        });
      } catch (e) {
        resolve(null);
      }
    });

    return orientationProbePromise;
  }

  /**
   * هل المتصفح طبّق اتجاه EXIF لوحده؟
   * بنحاول نعرف من أبعاد الملف الأول (قاطع في الحالات 5..8)،
   * وبعدها من فحص المتصفح، وأخيرًا بنفترض إنه بيلف (زي سفاري وكروم الحاليين).
   */
  function wasOrientedByBrowser(exif, decoded, probe) {
    if (exif && exif.orientation >= 5 && exif.orientation <= 8 && exif.width && exif.height) {
      var sameAsRaw = decoded.width === exif.width && decoded.height === exif.height;
      var swapped = decoded.width === exif.height && decoded.height === exif.width;
      if (swapped && !sameAsRaw) return true;
      if (sameAsRaw) return false;
    }
    if (probe === true || probe === false) return probe;
    return true;
  }

  /* ============================================================
   * 4) القص
   * ============================================================ */

  /**
   * مستطيل القص الافتراضي (وسط الصورة) بنسب 0..1.
   * aspect: 'square' | '4:3' | 'free' | رقم
   */
  function getCropRect(width, height, aspect) {
    var ratio = aspect;
    if (typeof ratio === 'string') ratio = ASPECTS[ratio];
    if (!ratio || !width || !height) {
      return { x: 0, y: 0, width: 1, height: 1 };
    }
    var imgAspect = width / height;
    if (imgAspect > ratio) {
      // الصورة أعرض من النسبة -> نقص من اليمين والشمال
      var w = ratio / imgAspect;
      return { x: (1 - w) / 2, y: 0, width: w, height: 1 };
    }
    // الصورة أطول من النسبة -> نقص من فوق وتحت
    var h = imgAspect / ratio;
    return { x: 0, y: (1 - h) / 2, width: 1, height: h };
  }

  /** بيحوّل مقص نسبي لمقص بالبكسل جوه حدود الصورة */
  function cropToPixels(crop, width, height) {
    var x = clamp(crop.x, 0, 1);
    var y = clamp(crop.y, 0, 1);
    var w = clamp(crop.width, 0.01, 1 - x);
    var h = clamp(crop.height, 0.01, 1 - y);
    return {
      x: x * width,
      y: y * height,
      width: w * width,
      height: h * height
    };
  }

  /* ============================================================
   * 5) الرسم: تعديل الاتجاه + التصغير
   * ============================================================ */

  function makeCanvas(width, height) {
    var canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    return canvas;
  }

  function get2d(canvas) {
    var ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    // Safari مبيحترمهاش، لكن مش بتعمل مشكلة لو اتجاهلت
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
    return ctx;
  }

  /**
   * تصغير تدريجي (نص بالنص) قبل الرسم النهائي.
   * ده اللي بيخلي الصورة نضيفة في Safari، لأن drawImage بخطوة واحدة
   * على فرق حجم كبير بيدي نتيجة مليانة تشويش.
   */
  function stepDown(source, sw, sh, targetW, targetH) {
    var cur = source;
    var cw = sw;
    var ch = sh;
    var guard = 0;
    while (cw / 2 >= targetW && ch / 2 >= targetH && guard < 8) {
      var c = makeCanvas(cw / 2, ch / 2);
      get2d(c).drawImage(cur, 0, 0, c.width, c.height);
      cur = c;
      cw = c.width;
      ch = c.height;
      guard++;
    }
    return { source: cur, width: cw, height: ch };
  }

  /**
   * بيرسم الصورة على كانفس بالاتجاه الصح.
   * النسبة بتتحسب من أبعاد المصدر الفعلية (اللي ممكن تكون اتصرّفت
   * في stepDown)، عشان الرسم يغطي الكانفس كله مش جزء منه.
   */
  function drawOriented(source, sw, sh, outW, outH, orientation) {
    var canvas = makeCanvas(outW, outH);
    var ctx = get2d(canvas);
    if (!sw || !sh) return canvas;

    // في الحالات 5..8 العرض والطول بيتبدلوا
    var transposed = orientation >= 5 && orientation <= 8;
    var s = transposed ? outW / sh : outW / sw;

    switch (orientation) {
      case 2: ctx.setTransform(-s, 0, 0, s, outW, 0); break;      // مرايا أفقي
      case 3: ctx.setTransform(-s, 0, 0, -s, outW, outH); break;  // لف 180
      case 4: ctx.setTransform(s, 0, 0, -s, 0, outH); break;      // مرايا رأسي
      case 5: ctx.setTransform(0, s, s, 0, 0, 0); break;          // تبديل محاور
      case 6: ctx.setTransform(0, s, -s, 0, outW, 0); break;      // لف 90 يمين
      case 7: ctx.setTransform(0, -s, -s, 0, outW, outH); break;
      case 8: ctx.setTransform(0, -s, s, 0, 0, outH); break;      // لف 90 شمال
      default: ctx.setTransform(s, 0, 0, s, 0, 0); break;
    }

    ctx.drawImage(source, 0, 0, sw, sh);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return canvas;
  }

  /* ============================================================
   * 6) الضغط
   * ============================================================ */

  function encodeCanvas(canvas, format, quality) {
    return new Promise(function (resolve) {
      if (canvas.toBlob) {
        try {
          canvas.toBlob(
            function (blob) {
              resolve(blob || null);
            },
            format,
            quality
          );
        } catch (e) {
          resolve(null);
        }
        return;
      }
      // متصفحات قديمة جدًا
      try {
        resolve(dataUrlToBlob(canvas.toDataURL(format, quality)));
      } catch (e) {
        resolve(null);
      }
    });
  }

  /**
   * بيضغط الكانفس لحد ما ينزل تحت الهدف.
   * الخطوات: نجرب WebP -> لو مش مدعوم JPEG -> ننزّل الجودة -> نصغّر الأبعاد.
   * بيرجّع أحسن نتيجة وصلنا لها حتى لو فوق الهدف (مع hitTarget: false).
   */
  function encodeWithinTarget(canvas, opts, attempts) {
    var format = 'image/webp';

    return encodeCanvas(canvas, format, opts.quality).then(function (probe) {
      // لو المتصفح مش بيعمل WebP بيرجّع PNG — وقتها نحوّل JPEG
      if (!probe || probe.type !== 'image/webp') {
        format = 'image/jpeg';
        probe = null;
      }

      var best = null;
      var working = canvas;
      var pass = 0;

      function remember(blob, quality, target) {
        attempts.push({
          type: blob.type,
          quality: Math.round(quality * 100),
          bytes: blob.size,
          width: target.width,
          height: target.height
        });
        if (!best || blob.size < best.blob.size) {
          best = {
            blob: blob,
            quality: quality,
            format: blob.type,
            width: target.width,
            height: target.height
          };
        }
      }

      function qualityRun() {
        var q = opts.quality;

        if (probe) {
          remember(probe, opts.quality, working);
          if (probe.size <= opts.targetBytes) return Promise.resolve(true);
          q = opts.quality - opts.qualityStep;
        }

        function step() {
          if (q < opts.minQuality - 1e-9) return Promise.resolve(false);
          return encodeCanvas(working, format, q).then(function (blob) {
            if (!blob) return false;
            remember(blob, q, working);
            if (blob.size <= opts.targetBytes) return true;
            q -= opts.qualityStep;
            return step();
          });
        }

        return step();
      }

      function nextPass(done) {
        if (done) return Promise.resolve(best);
        pass++;
        if (pass > opts.maxShrinkPasses) return Promise.resolve(best);

        // لسه كبير: نصغّر الأبعاد 15% ونعيد
        var shrunk = makeCanvas(working.width * 0.85, working.height * 0.85);
        get2d(shrunk).drawImage(working, 0, 0, shrunk.width, shrunk.height);
        working = shrunk;
        probe = null;
        return qualityRun().then(function (ok) {
          return nextPass(ok);
        });
      }

      return qualityRun().then(function (done) {
        return nextPass(done);
      });
    });
  }

  /* ============================================================
   * 7) تجهيز الصورة النهائية
   * ============================================================ */

  function resolveOptions(options) {
    var opts = {};
    var key;
    for (key in DEFAULTS) {
      if (Object.prototype.hasOwnProperty.call(DEFAULTS, key)) opts[key] = DEFAULTS[key];
    }
    if (options) {
      for (key in options) {
        if (Object.prototype.hasOwnProperty.call(options, key) && options[key] !== undefined) {
          opts[key] = options[key];
        }
      }
    }
    return opts;
  }

  function renderAndEncode(file, buffer, decoded, probe, opts, originalBytes) {
    var exif = readJpegExif(buffer);
    var orientation = exif ? exif.orientation : 1;
    var orientedByBrowser = wasOrientedByBrowser(exif, decoded, probe);

    // أبعاد الصورة زي ما المستخدم شايفها
    var transposed = orientation >= 5 && orientation <= 8;
    var displayW = orientedByBrowser ? decoded.width : transposed ? decoded.height : decoded.width;
    var displayH = orientedByBrowser ? decoded.height : transposed ? decoded.width : decoded.height;

    var cropRect = opts.crop
      ? {
          x: opts.crop.x,
          y: opts.crop.y,
          width: opts.crop.width,
          height: opts.crop.height
        }
      : getCropRect(displayW, displayH, opts.aspect);

    var cropPx = cropToPixels(cropRect, displayW, displayH);

    // نسبة الرسم النهائي (بنكبرش أبدًا)
    var scale = Math.min(1, opts.maxEdge / Math.max(cropPx.width, cropPx.height));
    var outW = Math.max(1, Math.round(cropPx.width * scale));
    var outH = Math.max(1, Math.round(cropPx.height * scale));

    // كانفس وسيط فيه الصورة كلها بالاتجاه الصح وبمقاس مناسب.
    // بنسقّف مساحته بـ 8 ميجابكسل عشان ما ناكلش ذاكرة الموبايل
    // (سفاري بترفض كانفس أكبر من 16 ميجابكسل).
    var si = scale;
    if (displayW * si * displayH * si > 8e6) {
      si = Math.sqrt(8e6 / (displayW * displayH));
    }
    var iw = Math.max(1, Math.round(displayW * si));
    si = iw / displayW;
    var ih = Math.max(1, Math.round(displayH * si));

    // تصغير تدريجي قبل الرسم لو الفرق كبير (جودة أنضف)
    var step = decoded.source;
    var stepW = decoded.width;
    var stepH = decoded.height;
    if (si < 0.5) {
      var targetW = orientedByBrowser ? iw : transposed ? ih : iw;
      var targetH = orientedByBrowser ? ih : transposed ? iw : ih;
      var reduced = stepDown(decoded.source, decoded.width, decoded.height, targetW, targetH);
      step = reduced.source;
      stepW = reduced.width;
      stepH = reduced.height;
    }

    var oriented;
    if (orientedByBrowser) {
      // المتصفح لفّها خلاص: مجرد تصغير
      oriented = makeCanvas(iw, ih);
      get2d(oriented).drawImage(step, 0, 0, stepW, stepH, 0, 0, iw, ih);
    } else {
      oriented = drawOriented(step, stepW, stepH, iw, ih, orientation);
    }

    // القص
    var finalCanvas = makeCanvas(outW, outH);
    get2d(finalCanvas).drawImage(
      oriented,
      cropPx.x * si,
      cropPx.y * si,
      cropPx.width * si,
      cropPx.height * si,
      0,
      0,
      outW,
      outH
    );

    var attempts = [];
    return encodeWithinTarget(finalCanvas, opts, attempts).then(function (best) {
      if (!best) throw new Error('الضغط فشل');

      return {
        blob: best.blob,                        // الملف الجاهز
        type: best.format,                      // image/webp أو image/jpeg
        width: best.width,
        height: best.height,
        bytes: best.blob.size,                  // الحجم بعد الضغط
        originalBytes: originalBytes,           // الحجم قبل
        savedBytes: originalBytes - best.blob.size,
        savedPercent: originalBytes
          ? Math.round((1 - best.blob.size / originalBytes) * 100)
          : 0,
        targetBytes: opts.targetBytes,
        hitTarget: best.blob.size <= opts.targetBytes,
        quality: Math.round(best.quality * 100),
        attempts: attempts,                     // كل المحاولات (للتشخيص)
        crop: cropRect,                         // المقص المستخدم (نسب)
        aspect: opts.aspect,
        orientation: orientation,               // اتجاه EXIF الأصلي
        rotatedHere: !orientedByBrowser && orientation !== 1, // احنا اللي لفّيناها
        originalWidth: displayW,                // أبعاد الصورة الأصلية (بالاتجاه الصح)
        originalHeight: displayH,
        originalName: file.name || '',
        originalType: file.type || '',
        exifStripped: true                      // إعادة الرسم بتشيل EXIF
      };
    });
  }

  /* ============================================================
   * 8) الدالة الرئيسية
   * ============================================================ */

  /**
   * processImage(file, options)
   *
   * @param {File|Blob} file  الصورة من input[type=file] أو من الكاميرا
   * @param {Object} options  { aspect, crop, maxEdge, targetBytes, quality, minQuality }
   * @returns {Promise<Object>} النتيجة
   */
  function processImage(file, options) {
    var opts = resolveOptions(options);
    if (!file) return Promise.reject(new Error('مفيش صورة'));

    var originalBytes = file.size || 0;
    var buffer = null;

    return readArrayBuffer(file)
      .then(function (buf) {
        buffer = buf;
        var blob = file.type ? file : new Blob([buf], { type: 'image/jpeg' });
        return decodeImage(blob);
      })
      .then(function (decoded) {
        return probeBrowserOrientation().then(function (probe) {
          return renderAndEncode(file, buffer, decoded, probe, opts, originalBytes);
        });
      });
  }

  /* ============================================================
   * 9) فحص الدعم (مفيد للصفحة لو حبت تطمن المستخدم)
   * ============================================================ */

  /**
   * بيرجّع { webp: bool, bitmap: bool } — هل المتصفح بيعمل WebP فعلًا؟
   * (Safari القديم بيرجّع PNG لو طلبت منه WebP، وده اللي بنكشفه هنا)
   */
  function detectSupport() {
    var result = {
      bitmap: typeof createImageBitmap === 'function',
      webp: false
    };
    if (typeof document === 'undefined') return Promise.resolve(result);

    var c = makeCanvas(2, 2);
    get2d(c).fillRect(0, 0, 2, 2);
    return encodeCanvas(c, 'image/webp', 0.8).then(function (blob) {
      result.webp = !!blob && blob.type === 'image/webp';
      return result;
    });
  }

  return {
    processImage: processImage,
    getCropRect: getCropRect,
    formatBytes: formatBytes,
    describeChange: describeChange,
    detectSupport: detectSupport,
    readJpegExif: readJpegExif,
    ASPECTS: ASPECTS,
    DEFAULTS: DEFAULTS
  };
});
