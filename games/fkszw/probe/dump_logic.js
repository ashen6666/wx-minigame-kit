(function () {
  var G = document.gameContext;
  var cc = G.cc;

  function findComp(node, name, depth) {
    if (!node || depth > 14) return null;
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      var cn = c && (c.__classname__ || (c.constructor && c.constructor.name));
      if (cn === name) return c;
    }
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) {
      var r = findComp(ch[j], name, depth + 1);
      if (r) return r;
    }
    return null;
  }

  function protoMethods(obj) {
    if (!obj) return [];
    var out = [];
    var p = Object.getPrototypeOf(obj);
    var guard = 0;
    while (p && guard++ < 5) {
      Object.getOwnPropertyNames(p).forEach(function (k) {
        if (k === "constructor") return;
        try {
          if (typeof obj[k] === "function") out.push(k);
        } catch (e) {}
      });
      p = Object.getPrototypeOf(p);
    }
    return out;
  }

  function j(v) {
    var seen = [];
    return JSON.stringify(v, function (key, val) {
      if (val == null || typeof val !== "object") return typeof val === "function" ? "[fn]" : val;
      if (seen.indexOf(val) >= 0) return "[cycle]";
      if (val._parent !== undefined && val._children !== undefined) return { __node: String(val.name || ""), active: !!val.active };
      if (val.node && val.__classname__) return { __comp: String(val.__classname__) };
      seen.push(val);
      return val;
    });
  }

  try {
    var scene = cc.director.getScene();
    var gl = findComp(scene, "GameLayer", 0);
    if (!gl) return j({ err: "no GameLayer" });
    var bs = gl.boardServices;
    var p1 = gl.part1ItemMgr;
    var p2 = gl.part2ItemMgr;
    var p3 = gl.part3ItemMgr;

    var typeNames = {};
    var ids = ["107", "14", "105", "101", "106", "1", "2", "3", "帽子", "交通玩具"];
    if (bs && typeof bs.itemTypeName === "function") {
      for (var i = 0; i < ids.length; i++) {
        try {
          typeNames[ids[i]] = bs.itemTypeName(ids[i]);
        } catch (e) {
          typeNames[ids[i]] = "err:" + e.message;
        }
        try {
          typeNames[ids[i] + "-1"] = bs.itemTypeName(ids[i] + "-1");
        } catch (e2) {}
      }
    }

    // collect unique type prefixes from scene
    var prefixes = {};
    function walk(node, depth) {
      if (!node || depth > 10) return;
      var nm = node.name || "";
      var m = /^(\d+)-\d+$/.exec(nm);
      if (m) prefixes[m[1]] = (prefixes[m[1]] || 0) + 1;
      var ch = node.children || [];
      for (var j = 0; j < ch.length; j++) walk(ch[j], depth + 1);
    }
    walk(scene, 0);
    var prefixNames = {};
    Object.keys(prefixes).forEach(function (p) {
      try {
        prefixNames[p] = bs.itemTypeName(p);
      } catch (e) {
        prefixNames[p] = null;
      }
      try {
        prefixNames[p + "@1"] = bs.itemTypeName(Number(p));
      } catch (e2) {}
    });

    // inspect one item node for extra userData / components deeper
    var sampleItem = null;
    function findItem(node, depth) {
      if (!node || depth > 12 || sampleItem) return;
      if (/^\d+-\d+$/.test(node.name || "") && node.children && node.children[0] && node.children[0].name === node.name) {
        sampleItem = node;
        return;
      }
      var ch = node.children || [];
      for (var j = 0; j < ch.length; j++) findItem(ch[j], depth + 1);
    }
    findItem(scene, 0);
    var sample = null;
    if (sampleItem) {
      var allComps = [];
      function dumpComps(n, path) {
        var cs = n._components || [];
        for (var i = 0; i < cs.length; i++) {
          var c = cs[i];
          if (!c) continue;
          var cn = c.__classname__ || (c.constructor && c.constructor.name);
          var fields = {};
          Object.keys(c).forEach(function (k) {
            if (k[0] === "_") return;
            var v = c[k];
            var t = typeof v;
            if (t === "function") return;
            if (v == null || t === "number" || t === "boolean" || t === "string") fields[k] = v;
            else fields[k] = t;
          });
          allComps.push({ path: path, type: cn, fields: fields, methods: protoMethods(c).slice(0, 40) });
        }
      }
      dumpComps(sampleItem, sampleItem.name);
      if (sampleItem.children[0]) dumpComps(sampleItem.children[0], sampleItem.name + "/" + sampleItem.children[0].name);
      sample = { id: sampleItem.name, comps: allComps, methods: protoMethods(sampleItem).slice(0, 20) };
    }

    // try reading order/buffer via bind helpers existence and private fields via JSON tricks
    function deepOwn(obj, depth) {
      if (!obj || depth > 2) return null;
      var o = {};
      var names = [];
      try {
        names = Object.getOwnPropertyNames(obj);
      } catch (e) {
        return null;
      }
      for (var i = 0; i < names.length; i++) {
        var k = names[i];
        try {
          var d = Object.getOwnPropertyDescriptor(obj, k);
          var v = d && "value" in d ? d.value : obj[k];
          var t = typeof v;
          if (t === "function") o[k] = "[fn]";
          else if (v == null || t === "number" || t === "boolean" || t === "string") o[k] = v;
          else if (Array.isArray(v)) o[k] = { arr: v.length, head: v.slice(0, 3).map(function (x) {
            return x && (x.name || x.id || typeof x);
          }) };
          else if (v._parent !== undefined) o[k] = "node:" + v.name;
          else o[k] = "obj";
        } catch (e2) {
          o[k] = "err";
        }
      }
      return o;
    }

    return j({
      err: null,
      typeNames: typeNames,
      prefixes: prefixes,
      prefixNames: prefixNames,
      p1methods: protoMethods(p1),
      p2methods: protoMethods(p2),
      p3methods: protoMethods(p3),
      bsMethods: protoMethods(bs),
      p1own: deepOwn(p1, 0),
      p2own: deepOwn(p2, 0),
      p3own: deepOwn(p3, 0),
      bsOwn: deepOwn(bs, 0),
      sample: sample,
      roundOwn: deepOwn(gl.round, 0)
    });
  } catch (e) {
    return j({ err: String(e.stack || e) });
  }
})();
