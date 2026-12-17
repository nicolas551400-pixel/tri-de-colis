/* Optimise La Route : calcul du meilleur ordre de passage (créneaux horaires + temps de route). */
(function (root) {
  "use strict";

  /* "08:30" -> 510 ; vide -> null */
  function toMin(s) {
    if (s == null || s === "") return null;
    var m = /^(\d{1,2}):(\d{2})$/.exec(s);
    return m ? (+m[1]) * 60 + (+m[2]) : null;
  }
  /* 510 -> "08:30" */
  function fmt(min) {
    if (min == null || !isFinite(min)) return "--:--";
    min = Math.round(min);
    while (min >= 1440) min -= 1440;
    while (min < 0) min += 1440;
    var h = Math.floor(min / 60), m = min % 60;
    return (h < 10 ? "0" : "") + h + ":" + (m < 10 ? "0" : "") + m;
  }
  /* distance à vol d'oiseau en km */
  function hav(a, b) {
    var r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lon - a.lon) * r;
    var x = Math.pow(Math.sin(dLa / 2), 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.pow(Math.sin(dLo / 2), 2);
    return 12742 * Math.asin(Math.sqrt(x));
  }
  /* estimation de secours (sans internet) en minutes : détour 1,3 et 38 km/h de moyenne */
  function fallbackMin(a, b) {
    return hav(a, b) * 1.3 / 38 * 60 + 1;
  }

  var LATE = 30; /* 1 minute de retard coûte autant que 30 minutes de route */

  /*
    ctx = { stops:[{from,to,service}], D:[[min]], O:[min]|null, E:[min]|null (trajet retour vers le point d'arrivée), t0:min }
    from / to = créneau en minutes (ou null), service = durée sur place en minutes
    D[i][j] = trajet de i vers j, O[j] = trajet du point de départ vers j
  */
  function evaluate(order, ctx, keep) {
    var t = ctx.t0, prev = -1, travel = 0, wait = 0, late = 0, legs = keep ? [] : null;
    for (var k = 0; k < order.length; k++) {
      var i = order[k], s = ctx.stops[i];
      var tt = prev < 0 ? (ctx.O ? ctx.O[i] : 0) : ctx.D[prev][i];
      var arr = t + tt, w = 0, l = 0;
      if (s.from != null && arr < s.from) { w = s.from - arr; arr = s.from; }
      if (s.to != null && arr > s.to) l = arr - s.to;
      travel += tt; wait += w; late += l;
      var dep = arr + s.service;
      if (keep) legs.push({ i: i, tt: tt, arr: arr, wait: w, late: l, dep: dep });
      t = dep; prev = i;
    }
    var back = 0;
    if (ctx.E && prev >= 0) { back = ctx.E[prev]; t += back; travel += back; }
    return { cost: (t - ctx.t0) + late * LATE, finish: t, travel: travel, wait: wait, late: late, back: back, legs: legs };
  }

  function rng(seed) {
    var s = seed >>> 0;
    return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }
  function range(n) { var a = []; for (var i = 0; i < n; i++) a.push(i); return a; }

  /* départ glouton : toujours le prochain arrêt qui peut être servi le plus tôt */
  function nearest(ctx) {
    var n = ctx.stops.length, left = range(n), order = [], t = ctx.t0, prev = -1;
    while (left.length) {
      var best = -1, bs = Infinity, bArr = 0;
      for (var k = 0; k < left.length; k++) {
        var i = left[k], s = ctx.stops[i];
        var tt = prev < 0 ? (ctx.O ? ctx.O[i] : 0) : ctx.D[prev][i];
        var arr = t + tt;
        if (s.from != null && arr < s.from) arr = s.from;
        var late = s.to != null && arr > s.to ? arr - s.to : 0;
        var sc = arr + late * LATE;
        if (sc < bs) { bs = sc; best = i; bArr = arr; }
      }
      order.push(best);
      left.splice(left.indexOf(best), 1);
      t = bArr + ctx.stops[best].service; prev = best;
    }
    return order;
  }
  /* départ par heure limite */
  function byDeadline(ctx) {
    return range(ctx.stops.length).sort(function (a, b) {
      var sa = ctx.stops[a], sb = ctx.stops[b];
      var da = sa.to != null ? sa.to : (sa.from != null ? sa.from + 1000 : 1e9);
      var db = sb.to != null ? sb.to : (sb.from != null ? sb.from + 1000 : 1e9);
      return da - db || a - b;
    });
  }

  /* amélioration locale : déplacer des morceaux, inverser des tronçons */
  function localSearch(order, ctx, deadline) {
    var cur = order.slice(), n = cur.length, cc = evaluate(cur, ctx).cost, imp = true;
    while (imp) {
      imp = false;
      if (deadline && Date.now() > deadline) break;
      for (var len = 1; len <= 3 && !imp; len++) {
        for (var i = 0; i + len <= n && !imp; i++) {
          var seg = cur.slice(i, i + len), rest = cur.slice(0, i).concat(cur.slice(i + len));
          for (var j = 0; j <= rest.length && !imp; j++) {
            if (j === i) continue;
            var variants = len > 1 ? [seg, seg.slice().reverse()] : [seg];
            for (var v = 0; v < variants.length; v++) {
              var cand = rest.slice(0, j).concat(variants[v], rest.slice(j));
              var c = evaluate(cand, ctx).cost;
              if (c < cc - 1e-9) { cur = cand; cc = c; imp = true; break; }
            }
          }
        }
      }
      for (var a = 0; a < n - 1 && !imp; a++) {
        for (var b = a + 1; b < n && !imp; b++) {
          var cand2 = cur.slice(0, a).concat(cur.slice(a, b + 1).reverse(), cur.slice(b + 1));
          var c2 = evaluate(cand2, ctx).cost;
          if (c2 < cc - 1e-9) { cur = cand2; cc = c2; imp = true; }
        }
      }
    }
    return { order: cur, cost: cc };
  }

  /* recherche exacte avec élagage (petites tournées) */
  function exact(ctx, bound) {
    var n = ctx.stops.length, best = null, bc = bound, nodes = 0, used = [], ord = [];
    for (var z = 0; z < n; z++) used.push(false);
    function rec(t, prev, late) {
      if (++nodes > 3e6) return;
      var base = (t - ctx.t0) + late * LATE;
      if (base >= bc - 1e-9) return;
      if (ord.length === n) {
        var fin = base + (ctx.E ? ctx.E[prev] : 0);
        if (fin < bc - 1e-9) { bc = fin; best = ord.slice(); }
        return;
      }
      for (var i = 0; i < n; i++) {
        if (used[i]) continue;
        var s = ctx.stops[i];
        var tt = prev < 0 ? (ctx.O ? ctx.O[i] : 0) : ctx.D[prev][i];
        var arr = t + tt;
        if (s.from != null && arr < s.from) arr = s.from;
        var l = s.to != null && arr > s.to ? arr - s.to : 0;
        used[i] = true; ord.push(i);
        rec(arr + s.service, i, late + l);
        ord.pop(); used[i] = false;
      }
    }
    rec(ctx.t0, -1, 0);
    return best ? { order: best, cost: bc } : null;
  }

  function optimize(ctx, opts) {
    opts = opts || {};
    var n = ctx.stops.length;
    if (n < 2) return range(n);
    var deadline = Date.now() + (opts.budgetMs || 2500);
    var starts = [nearest(ctx), byDeadline(ctx)];
    var rand = rng(20261216), extra = n <= 10 ? 4 : (n <= 20 ? 8 : 4);
    for (var k = 0; k < extra; k++) {
      var o = range(n);
      for (var i = n - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)), x = o[i]; o[i] = o[j]; o[j] = x; }
      starts.push(o);
    }
    var best = null;
    for (var s = 0; s < starts.length; s++) {
      var r = localSearch(starts[s], ctx, deadline);
      if (!best || r.cost < best.cost) best = r;
      if (s >= 2 && Date.now() > deadline) break;
    }
    if (n <= 10 && !opts.noExact) {
      var e = exact(ctx, best.cost);
      if (e) best = e;
    }
    return best.order;
  }

  /* ---------- lecture d'une photo : extraire adresse(s) et nom du texte lu ---------- */
  var L = "A-Za-zÀ-ÿ";
  var STREET = new RegExp("(?<![" + L + "])(rue|avenue|av\\.?|bd|boulevard|chemin|ch\\.|route|rte|impasse|imp\\.?|all[ée]e|place|pl\\.?|quai|cours|square|passage|chauss[ée]e|faubourg|rond[- ]point|za|zi|zac|parc|lotissement|r[ée]sidence|voie|sentier|esplanade|mail|villa|hameau|lieu[- ]?dit)(?![" + L + "])", "i");
  var POSTAL = new RegExp("(?<!\\d)(\\d{2} ?\\d{3})(?!\\d)[ ,\\-]*([" + L + "][" + L + "'’\\- ]{1,40})?");
  var WEAK = /^(parc|cours|mail|villa|voie|square|passage|esplanade|sentier|hameau|r[ée]sidence|lotissement|za|zi|zac|pl\.?|ch\.|imp\.?)$/i;
  var NONAME = /(t[ée]l|fax|r[ée]f|colis|poids|www|@|exp[ée]diteur|destinataire|livraison|adresse|contact|bon|page|date|kg)/i;

  function cleanLine(l) { return l.replace(/[|_~\\\[\]{}<>«»=*#]+/g, " ").replace(/\s+/g, " ").trim(); }
  /* mot de rue trouvé ? (« Pharmacie du Parc » n'est pas une adresse : les mots ambigus exigent un numéro avant) */
  function streetMatch(l) {
    var m = STREET.exec(l);
    if (!m) return null;
    if (WEAK.test(m[1]) && !/\d/.test(l.slice(0, m.index))) return null;
    return m;
  }
  function looksLikeName(l) {
    if (!l || l.length < 3 || l.length > 40) return false;
    if (streetMatch(l) || POSTAL.test(l) || NONAME.test(l)) return false;
    if ((l.match(/\d/g) || []).length > 2) return false;
    return new RegExp("[" + L + "]{3}").test(l);
  }
  function parseScan(text) {
    var lines = String(text || "").split(/\r?\n/).map(cleanLine).filter(function (l) { return l.length > 2; });
    var out = [], seen = {};
    function push(query, note) {
      query = query.replace(/\s+/g, " ").replace(/^[\s:;,.\-]+|[\s:;,.\-]+$/g, "");
      var k = query.toLowerCase();
      if (query.length < 6 || seen[k]) return;
      seen[k] = 1; out.push({ query: query, note: note || "" });
    }
    function noteBefore(i) {
      for (var j = i - 1; j >= Math.max(0, i - 2); j--) if (looksLikeName(lines[j])) return lines[j];
      return "";
    }
    for (var i = 0; i < lines.length && out.length < 5; i++) {
      if (!streetMatch(lines[i])) continue;
      var street = lines[i].replace(/^.*?(adresse|adr\.?)\s*:?\s*/i, ""), postal = "", city = "";
      var pm = POSTAL.exec(street);
      if (pm && pm.index > 0) { street = street.slice(0, pm.index); postal = pm[1].replace(/ /g, ""); city = (pm[2] || "").trim(); }
      else {
        for (var j = i + 1; j <= Math.min(lines.length - 1, i + 2); j++) {
          var q = POSTAL.exec(lines[j]);
          if (q && q.index <= 2) { postal = q[1].replace(/ /g, ""); city = (q[2] || "").trim(); break; }
        }
      }
      street = street.replace(/\b0[1-9]([ .]?\d{2}){4}\b/g, "").trim(); /* numéro de téléphone collé à la ligne */
      if (!/[A-Za-zÀ-ÿ]{3}/.test(street)) continue;
      push(street + (postal ? " " + postal : "") + (city ? " " + city : ""), noteBefore(i));
    }
    if (!out.length) {
      for (var k2 = 0; k2 < lines.length && out.length < 3; k2++) {
        var p2 = POSTAL.exec(lines[k2]);
        if (p2 && k2 > 0 && !NONAME.test(lines[k2 - 1]) && /[A-Za-zÀ-ÿ]{3}/.test(lines[k2 - 1])) push(lines[k2 - 1] + " " + lines[k2], "");
      }
    }
    return out;
  }

  var api = { parseScan: parseScan, toMin: toMin, fmt: fmt, hav: hav, fallbackMin: fallbackMin, evaluate: evaluate, optimize: optimize, _localSearch: localSearch, _nearest: nearest, _exact: exact, LATE: LATE };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.Core = api;
})(typeof self !== "undefined" ? self : this);
