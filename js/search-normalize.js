/*!
 * search-normalize.js
 * ---------------------------------------------------------------
 * بحث عربي متسامح مع الأخطاء الإملائية، لصفحة الطلبات.
 *
 * العميل بيكتب بسرعة وبطريقته: «سورى» بدل «سوري»، «لوتس» بالتطويل،
 * «بالفراوله» بدل «بالفراولة»، «الكريب» وهو اسمه «كريب»، «ايسكريم»
 * من غير مسافة، «p3psi» بدل «pepsi». البحث لازم يستحمّل ده كله.
 *
 * الطريقة: بنطبّع النص (نوحّد الحروف ونشيل التشكيل) قبل المقارنة،
 * وبنحتفظ بالنص الأصلي عشان يظهر للعميل زي ما هو.
 *
 * خمس صيغ لكل نص، بنقارن كل صيغة بصيغتها:
 *   1) strict   : الحروف موحّدة والتشكيل والتطويل مش موجودين.
 *   2) loose    : زيادة «ال» اللي في أول الكلمات مش موجودة.
 *   3) squeezed : الحروف المكررة بتبقى حرف واحد.
 *   4) nospace  : من غير مسافات (ايسكريم = ايس كريم).
 *   5) latin    : 0->o و 3->e و 4->a ... للكتابة اللاتينية السريعة.
 *
 * لو مفيش نتيجة: بنجرب كلمة كلمة من الاستعلام (بمسافة تعديل صغيرة)،
 * وبعدها بنرجّع أقرب ٣ أسماء عشان الصفحة تقول «جرب كذا».
 *
 * الاستخدام في الصفحة:
 *   <script src="js/search-normalize.js"></script>
 *   var res = SearchNormalize.searchItems(MENU, input.value);
 *   res.items        // الأصناف المطابقة (كائنات القايمة الأصلية)
 *   res.matchMode    // 'all' | 'direct' | 'words' | 'suggestions'
 *   res.suggestions  // [{ name, item, distance }] لو مفيش نتائج
 *
 * بيشتغل كمان في Node للاختبار: require('./search-normalize.js')
 * ---------------------------------------------------------------
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api; // للاختبار في Node
  }
  if (root) {
    root.SearchNormalize = api; // للمتصفح
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ============================================================
   * 1) التطبيع (normalize)
   * ============================================================ */

  // حروف عربية بتتكتب بأشكال مختلفة وبتتقرأ زي بعض.
  // بنوحّدها كلها في اتجاه واحد، وبالتالي الاتجاه التاني بيتغطى لوحده
  // (ة->ه معناها إن «بالفراولة» و«بالفراوله» بقوا نفس النص).
  var LETTER_MAP = {
    '\u0649': '\u064A', // ى ألف مقصورة   -> ي
    '\u0626': '\u064A', // ئ ياء بهمزة    -> ي
    '\u06CC': '\u064A', // ی ياء فارسية   -> ي
    '\u06D2': '\u064A', // ے              -> ي
    '\u0629': '\u0647', // ة تاء مربوطة   -> ه
    '\u06BE': '\u0647', // ھ هاء           -> ه
    '\u06C1': '\u0647', // ہ هاء           -> ه
    '\u0623': '\u0627', // أ ألف بهمزة فوق -> ا
    '\u0625': '\u0627', // إ ألف بهمزة تحت -> ا
    '\u0622': '\u0627', // آ ألف ممدودة   -> ا
    '\u0671': '\u0627', // ٱ ألف وصل       -> ا
    '\u0624': '\u0648', // ؤ واو بهمزة    -> و
    '\u06A9': '\u0643', // ک كاف فارسية   -> ك
    '\u0621': ''        // ء همزة لوحدها  -> بتتشال (مساء = مسا)
  };
  var LETTERS_RE = /[\u0649\u0626\u06CC\u06D2\u0629\u06BE\u06C1\u0623\u0625\u0622\u0671\u0624\u06A9\u0621]/g;

  // التشكيل والعلامات الصغيرة (فتحة، ضمة، شدة، سكون، تنوين،
  // والعلامات القرآنية، والألف الصغيرة فوق U+0670)
  var DIACRITICS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;

  // التطويل: كـــريب -> كريب
  var TATWEEL_RE = /\u0640/g;

  // حروف مخفية/صفرية بتحصل من الكيبورد أو من النسخ واللصق
  var INVISIBLE_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

  // أرقام عربية-هندية (٠١٢) وفارسية (۰۱۲) -> أرقام إنجليزية
  var AR_DIGITS_RE = /[\u0660-\u0669]/g;
  var FA_DIGITS_RE = /[\u06F0-\u06F9]/g;

  function digitToAscii(ch, base) {
    return String.fromCharCode(ch.charCodeAt(0) - base + 48);
  }

  /**
   * بيحوّل أي نص لصيغة موحّدة للمقارنة.
   * بيرجّع نص إنجليزي صغير (lowercase) بحروف عربية موحّدة ومسافات مفردة.
   * مبيستخدمش للعرض — العرض بيستخدم النص الأصلي.
   */
  function normalize(text) {
    if (text === null || text === undefined) return '';
    var s = String(text);

    // NFKC بتحوّل الأشكال المتصلة والربطات لأصلها:
    // ﻻ -> لا، ﻣﻜﺮﻭﻧﺔ -> مكرونة، ﷲ -> الله، والحروف اللاتينية العريضة.
    if (s.normalize) s = s.normalize('NFKC');

    s = s.replace(DIACRITICS_RE, '');
    s = s.replace(TATWEEL_RE, '');
    s = s.replace(INVISIBLE_RE, '');
    s = s.replace(LETTERS_RE, function (ch) {
      var mapped = LETTER_MAP[ch];
      return mapped === undefined ? ch : mapped;
    });

    // الأرقام
    s = s.replace(AR_DIGITS_RE, function (ch) {
      return digitToAscii(ch, 0x0660);
    });
    s = s.replace(FA_DIGITS_RE, function (ch) {
      return digitToAscii(ch, 0x06F0);
    });

    // الحروف اللاتينية مش بتتفرق كبيرة/صغيرة
    s = s.toLowerCase();

    // مسافات متكررة أو في الأول والآخر
    s = s.replace(/\s+/g, ' ').trim();

    return s;
  }

  /**
   * بيشيل «ال» من أول كل كلمة، عشان «الكريب» و«كريب» يبقوا واحد.
   * بنشيلها بس لو الكلمة بعدها ٣ حروف على الأقل، عشان ما نبوّزش كلمة زي «الي».
   */
  function stripAl(text) {
    if (!text) return '';
    return text
      .split(' ')
      .map(function (word) {
        if (word.length >= 4 && word.slice(0, 2) === '\u0627\u0644') {
          return word.slice(2); // «ال» + حرفين على الأقل
        }
        return word;
      })
      .join(' ');
  }

  /** بيقلّص الحروف المكررة: «كريبب» -> «كريب»، «سوووري» -> «سوري» */
  function squeeze(text) {
    if (!text) return '';
    return text.replace(/([^\s])\1+/g, '$1');
  }

  /** بيشيل المسافات كلها: «ايس كريم» -> «ايسكريم» */
  function removeSpaces(text) {
    if (!text) return '';
    return text.replace(/\s+/g, '');
  }

  // الأرقام اللي الناس بتكتبها مكان الحروف وهي بتكتب بسرعة
  var LATIN_SWAPS = {
    '0': 'o',
    '1': 'i',
    '3': 'e',
    '4': 'a',
    '5': 's',
    '7': 't',
    '8': 'b',
    '@': 'a',
    '$': 's'
  };
  var LATIN_SWAPS_RE = /[0134578@$]/g;

  /** «p3psi» -> «pepsi»، «c0la» -> «cola» */
  function latinSwap(text) {
    if (!text) return '';
    return text.replace(LATIN_SWAPS_RE, function (ch) {
      return LATIN_SWAPS[ch] || ch;
    });
  }

  // الصيغ الخمسة بترتيبها، وأول صيغة (strict) هي الأدق
  var FORM_NAMES = ['strict', 'loose', 'squeezed', 'nospace', 'latin'];
  var FORM_RANK = { strict: 5, loose: 4, squeezed: 3, nospace: 2, latin: 1 };

  /**
   * بيرجّع الصيغ الخمسة لأي نص، بنفس الترتيب دايمًا.
   * الترتيب مهم: الصيغة رقم ك في الاستعلام بتتقارن بالصيغة رقم ك في الصنف.
   */
  function buildForms(text) {
    var strict = normalize(text);
    var loose = stripAl(strict);
    var squeezed = squeeze(loose);
    var nospace = removeSpaces(squeezed);
    var latin = latinSwap(nospace);
    return [strict, loose, squeezed, nospace, latin];
  }

  /* ============================================================
   * 2) مسافة التعديل (Levenshtein)
   * ============================================================ */

  /**
   * أقل عدد تعديلات (حذف/إضافة/تبديل) لتحويل a إلى b.
   * بنستخدم صفين بس بدل مصفوفة كاملة عشان السرعة والذاكرة.
   */
  function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;

    var prev = new Array(b.length + 1);
    var cur = new Array(b.length + 1);
    var i, j;

    for (j = 0; j <= b.length; j++) prev[j] = j;

    for (i = 1; i <= a.length; i++) {
      cur[0] = i;
      for (j = 1; j <= b.length; j++) {
        var cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
        cur[j] = Math.min(
          prev[j] + 1,       // حذف
          cur[j - 1] + 1,    // إضافة
          prev[j - 1] + cost // تبديل
        );
      }
      var tmp = prev;
      prev = cur;
      cur = tmp;
    }
    return prev[b.length];
  }

  // كام حرف نسمح نغلط فيهم في الكلمة الواحدة.
  // «فرخ» بدل «فراخ» غلطة واحدة على كلمة ٣ حروف، والعميل بيعملها كتير،
  // فبنسمح بواحدة من ٣ حروف. أقل من كده مفيش سماح عشان ما نلخبطش القايمة.
  function allowedTypos(length) {
    if (length <= 2) return 0;
    if (length <= 6) return 1;
    return 2;
  }

  /* ============================================================
   * 3) درجات التطابق
   * ============================================================ */

  var SCORE = {
    exactName: 120,     // الاسم كله
    nameStarts: 100,    // الاسم يبدأ بالاستعلام
    nameWordStarts: 90, // كلمة جوّه الاسم تبدأ بالاستعلام
    nameContains: 80,   // الاستعلام موجود جوّه الاسم
    descStarts: 60,     // الوصف يبدأ بالاستعلام
    descContains: 50    // الاستعلام موجود جوّه الوصف
  };

  /**
   * جودة تطابق نص واحد مع استعلام.
   * بيرجّع رقم من SCORE أو صفر لو مفيش تطابق.
   */
  function matchQuality(text, query) {
    if (!text || !query) return 0;
    if (text === query) return SCORE.exactName;
    if (text.indexOf(query) === 0) return SCORE.nameStarts;

    var words = text.split(' ');
    for (var i = 0; i < words.length; i++) {
      if (words[i] && words[i].indexOf(query) === 0) return SCORE.nameWordStarts;
    }
    if (text.indexOf(query) !== -1) return SCORE.nameContains;
    return 0;
  }

  /** نفس الحكاية للوصف، بدرجات أقل */
  function descQuality(text, query) {
    if (!text || !query) return 0;
    if (text.indexOf(query) === 0) return SCORE.descStarts;
    if (text.indexOf(query) !== -1) return SCORE.descContains;
    return 0;
  }

  /**
   * أفضل درجة لصنف واحد على كل الصيغ.
   * بيرجّع { score, field, form } أو null.
   */
  function scoreItem(itemForms, descForms, queryForms) {
    var best = null;

    for (var i = 0; i < FORM_NAMES.length; i++) {
      var q = queryForms[i];
      if (!q) continue;
      // الصيغة الأصلية: حرفين على الأقل.
      // الصيغ المخففة (من غير «ال»/تكرار/مسافات): ٣ حروف على الأقل،
      // وإلا «زززززز» تبقى «ز» وتلاقي أي صنف فيه حرف ز.
      if (i === 0 ? q.length < 2 : q.length < 3) continue;

      var rank = FORM_RANK[FORM_NAMES[i]];

      var nameQ = matchQuality(itemForms[i], q);
      if (nameQ) {
        var nameScore = nameQ + rank;
        if (!best || nameScore > best.score) {
          best = { score: nameScore, field: 'name', form: FORM_NAMES[i] };
        }
      }

      var descQ = descQuality(descForms[i], q);
      if (descQ) {
        var descScore = descQ + rank;
        if (!best || descScore > best.score) {
          best = { score: descScore, field: 'description', form: FORM_NAMES[i] };
        }
      }
    }

    return best;
  }

  /* ============================================================
   * 4) البحث بكلمة كلمة (لو البحث المباشر ملقاش حاجة)
   * ============================================================ */

  // كلمات بتتكرر في الاستعلام ومش بتضيف معنى
  var STOP_WORDS = {
    'مع': 1, 'في': 1, 'من': 1, 'على': 1, 'عن': 1, 'او': 1, 'و': 1,
    'بل': 1, 'بس': 1, 'انا': 1, 'عايز': 1, 'عاوز': 1, 'ممكن': 1,
    'ال': 1, 'حبه': 1, 'شويه': 1, 'كمان': 1
  };

  /**
   * تطابق كلمة استعلام واحدة مع كلمات الصنف.
   * بيرجّع 2 لو تطابق حرفي، 1 لو بمسافة تعديل مسموحة، 0 لو مفيش.
   */
  function wordMatchWeight(queryWord, itemText) {
    if (!queryWord || !itemText) return 0;
    if (itemText.indexOf(queryWord) !== -1) return 2;

    var allowed = allowedTypos(queryWord.length);
    if (allowed === 0) return 0;

    var words = itemText.split(' ');
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      if (!w) continue;
      // فرق الطول الكبير مش محتاج حساب
      if (Math.abs(w.length - queryWord.length) > allowed) continue;
      if (levenshtein(queryWord, w) <= allowed) return 1;
    }
    return 0;
  }

  /**
   * البحث بكلمة كلمة: «كريب شكولاته» لازم يلاقي «كريب شوكولاتة»
   * حتى لو كلمة منهم مكتوبة غلط.
   */
  function searchByWords(items, queryForms, opts) {
    // بناخد الكلمات من الصيغة المضغوطة، عشان «سوووري» تبقى «سوري»
    var queryWords = queryForms[2].split(' ').filter(function (w) {
      return w.length >= 3 && !STOP_WORDS[w];
    });
    if (!queryWords.length) return [];

    var scored = [];

    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item || typeof item !== 'object') continue;

      var nameText = squeeze(stripAl(normalize(item[opts.nameField])));
      var descText = squeeze(stripAl(normalize(item[opts.descField])));

      var total = 0;
      var hits = 0;

      for (var w = 0; w < queryWords.length; w++) {
        var qw = queryWords[w];
        var weight = wordMatchWeight(qw, nameText);
        if (weight) {
          total += qw.length * weight;
          hits++;
          continue;
        }
        // الوصف بوزن أقل
        var descWeight = wordMatchWeight(qw, descText);
        if (descWeight) {
          total += qw.length * descWeight * 0.5;
          hits++;
        }
      }

      if (hits > 0) {
        scored.push({ item: item, score: total, hits: hits, index: i });
      }
    }

    scored.sort(function (a, b) {
      if (b.hits !== a.hits) return b.hits - a.hits;
      if (b.score !== a.score) return b.score - a.score;
      return a.index - b.index;
    });

    return scored.map(function (row) {
      return row.item;
    });
  }

  /* ============================================================
   * 5) البحث الرئيسي
   * ============================================================ */

  var DEFAULT_OPTIONS = {
    nameField: 'name',        // اسم الحقل اللي فيه اسم الصنف
    descField: 'description', // اسم الحقل اللي فيه الوصف
    suggestionLimit: 3,       // عدد الاقتراحات لو مفيش نتائج خالص
    useWordFallback: true     // نجرب كلمة كلمة قبل ما نقترح أسماء
  };

  /**
   * البحث الرئيسي.
   *
   * @param {Array}  items   أصناف القايمة [{ name, description, ... }]
   * @param {String} query   اللي العميل كتبه
   * @param {Object} options { nameField, descField, suggestionLimit, useWordFallback }
   * @returns {{
   *   query: string,            // اللي اتكتب زي ما هو (للعرض)
   *   normalizedQuery: string,  // بعد التطبيع
   *   isEmptyQuery: boolean,    // استعلام فاضي = كل الأصناف
   *   matchMode: string,        // 'all' | 'direct' | 'words' | 'suggestions'
   *   items: Array,             // الأصناف المطابقة بالترتيب الأفضل
   *   suggestions: Array        // [{ name, item, distance }]
   * }}
   */
  function searchItems(items, query, options) {
    var list = Array.isArray(items) ? items : [];
    var opts = {};
    var key;
    for (key in DEFAULT_OPTIONS) {
      if (Object.prototype.hasOwnProperty.call(DEFAULT_OPTIONS, key)) {
        opts[key] = DEFAULT_OPTIONS[key];
      }
    }
    if (options) {
      for (key in options) {
        if (Object.prototype.hasOwnProperty.call(options, key) && options[key] !== undefined) {
          opts[key] = options[key];
        }
      }
    }

    var rawQuery = query === null || query === undefined ? '' : String(query);
    var queryForms = buildForms(rawQuery);

    // استعلام فاضي: نرجّع القايمة كله زي ما هو
    if (!queryForms[0]) {
      return {
        query: rawQuery,
        normalizedQuery: '',
        isEmptyQuery: true,
        matchMode: 'all',
        items: list.slice(),
        suggestions: []
      };
    }

    // (أ) تطابق مباشر على كل الصيغ
    var scored = [];
    var i;
    for (i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || typeof item !== 'object') continue;
      var itemForms = buildForms(item[opts.nameField]);
      var descForms = buildForms(item[opts.descField]);
      var hit = scoreItem(itemForms, descForms, queryForms);
      if (hit) {
        scored.push({ item: item, score: hit.score, index: i });
      }
    }

    if (scored.length) {
      scored.sort(function (a, b) {
        if (b.score !== a.score) return b.score - a.score;
        return a.index - b.index; // عند التساوي نحافظ على ترتيب القايمة
      });
      return {
        query: rawQuery,
        normalizedQuery: queryForms[0],
        isEmptyQuery: false,
        matchMode: 'direct',
        items: scored.map(function (row) {
          return row.item;
        }),
        suggestions: []
      };
    }

    // (ب) كلمة كلمة: لو استعلام من كلمتين وواحدة مكتوبة غلط
    if (opts.useWordFallback) {
      var byWords = searchByWords(list, queryForms, opts);
      if (byWords.length) {
        return {
          query: rawQuery,
          normalizedQuery: queryForms[0],
          isEmptyQuery: false,
          matchMode: 'words',
          items: byWords,
          suggestions: []
        };
      }
    }

    // (ج) مفيش أي حاجة: أقرب ٣ أسماء عشان الصفحة تقول «جرب كذا»
    var q = queryForms[2]; // الصيغة الوسط (من غير «ال» ومن غير تكرار)
    var distances = [];
    for (i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || typeof it !== 'object') continue;
      var nameText = it[opts.nameField];
      if (!nameText) continue;

      var nameNorm = squeeze(stripAl(normalize(nameText)));
      var best = levenshtein(q, nameNorm);
      var words = nameNorm.split(' ');
      for (var w = 0; w < words.length; w++) {
        if (!words[w]) continue;
        var d = levenshtein(q, words[w]);
        if (d < best) best = d;
      }

      distances.push({
        name: String(nameText), // الاسم الأصلي للعرض
        item: it,
        distance: best
      });
    }
    distances.sort(function (a, b) {
      return a.distance - b.distance;
    });

    return {
      query: rawQuery,
      normalizedQuery: queryForms[0],
      isEmptyQuery: false,
      matchMode: 'suggestions',
      items: [],
      suggestions: distances.slice(0, opts.suggestionLimit)
    };
  }

  return {
    normalize: normalize,
    stripAl: stripAl,
    squeeze: squeeze,
    removeSpaces: removeSpaces,
    latinSwap: latinSwap,
    buildForms: buildForms,
    searchItems: searchItems,
    levenshtein: levenshtein
  };
});
