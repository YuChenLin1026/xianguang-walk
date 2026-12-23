/*
 * dc-lite.js
 * 憲光二村網站與走讀憲光 App 公開版的小型樣板渲染器，為這個專案自己寫的。
 * 頁面把版面放在 <template id="dc-tpl">，互動邏輯寫成
 *   class Component extends DCLogic { renderVals() { return {...} } }
 * 支援：{{名稱}} 與 {{a.b}} 取值、<sc-for list="{{清單}}" as="d">、
 * <sc-if value="{{條件}}">、onClick="{{函式}}"、onChange="{{函式}}"（打字時就會觸發），以及 this.state / this.setState()。
 * 每次狀態改變會重新產生畫面，再逐一比對既有節點更新，所以捲動位置和輸入框內容會留著。
 */
(function () {
  'use strict';

  var HOLE = /\{\{\s*([\w$.]+)\s*\}\}/g;
  var ONE = /^\{\{\s*([\w$.]+)\s*\}\}$/;

  function lookup(path, scope) {
    if (path === 'true') return true;
    if (path === 'false') return false;
    if (path === 'null') return null;
    if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
    var parts = path.split('.');
    var v = scope;
    for (var i = 0; i < parts.length; i++) {
      if (v == null) return undefined;
      v = v[parts[i]];
    }
    return v;
  }

  function interp(text, scope, isText) {
    return text.replace(HOLE, function (_, path) {
      var v = lookup(path, scope);
      if (v == null || (isText && typeof v === 'boolean')) return '';
      return String(v);
    });
  }

  function DCLogic(props) {
    this.props = props || {};
    this.state = {};
  }
  DCLogic.prototype.setState = function (patch, done) {
    var next = typeof patch === 'function' ? patch(this.state, this.props) : patch;
    this.state = Object.assign({}, this.state, next);
    if (this.__update) this.__update();
    if (typeof done === 'function') Promise.resolve().then(done);
  };
  DCLogic.prototype.forceUpdate = function () {
    if (this.__update) this.__update();
  };
  DCLogic.prototype.componentDidMount = function () {};
  DCLogic.prototype.componentDidUpdate = function () {};
  DCLogic.prototype.componentWillUnmount = function () {};
  DCLogic.prototype.renderVals = function () {
    return {};
  };

  function build(src, scope, ctx, out) {
    for (var n = src.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) {
        out.push(document.createTextNode(n.data.indexOf('{{') < 0 ? n.data : interp(n.data, scope, true)));
        continue;
      }
      if (n.nodeType !== 1) continue;
      var tag = n.localName;
      if (tag === 'sc-for') {
        var lm = ONE.exec(n.getAttribute('list') || '');
        var list = lm ? lookup(lm[1], scope) : null;
        var as = n.getAttribute('as') || 'item';
        if (list && list.length) {
          for (var i = 0; i < list.length; i++) {
            var sub = Object.create(scope);
            sub[as] = list[i];
            build(n, sub, ctx, out);
          }
        }
        continue;
      }
      if (tag === 'sc-if') {
        var vm = ONE.exec(n.getAttribute('value') || '');
        if (vm && lookup(vm[1], scope)) build(n, scope, ctx, out);
        continue;
      }
      var el = document.importNode(n, false);
      var attrs = n.attributes;
      for (var j = 0; j < attrs.length; j++) {
        var name = attrs[j].name;
        var val = attrs[j].value;
        if (val.indexOf('{{') < 0) continue;
        var one = ONE.exec(val);
        if (/^on[a-z]+$/.test(name)) {
          el.removeAttribute(name);
          var fn = one ? lookup(one[1], scope) : null;
          if (typeof fn === 'function') {
            var type = name.slice(2);
            var id = 'h' + ctx.count++;
            ctx.handlers[id] = fn;
            ctx.types[type] = true;
            el.setAttribute('data-dc-' + type, id);
            // 跟畫布一樣：onChange 在打字的當下就觸發
            if (type === 'change') {
              ctx.types.input = true;
              el.setAttribute('data-dc-input', id);
            }
          }
        } else if (one) {
          var v = lookup(one[1], scope);
          if (v == null || (v === false && name.indexOf('aria-') !== 0)) el.removeAttribute(name);
          else el.setAttribute(name, String(v));
        } else {
          el.setAttribute(name, interp(val, scope, false));
        }
      }
      var kids = [];
      build(n, scope, ctx, kids);
      for (var k = 0; k < kids.length; k++) el.appendChild(kids[k]);
      out.push(el);
    }
  }

  function sameKind(a, b) {
    return a.nodeType === b.nodeType && a.nodeName === b.nodeName && a.namespaceURI === b.namespaceURI;
  }

  function morphChildren(live, next) {
    var cur = Array.prototype.slice.call(live.childNodes);
    var i;
    for (i = 0; i < next.length; i++) {
      var c = cur[i];
      var n = next[i];
      if (!c) live.appendChild(n);
      else if (sameKind(c, n)) morph(c, n);
      else live.replaceChild(n, c);
    }
    for (; i < cur.length; i++) live.removeChild(cur[i]);
  }

  // 使用者自己打開的 <details> 不要被重繪關掉
  var KEEP = { DETAILS: 'open', DIALOG: 'open' };

  function morph(c, n) {
    if (c.nodeType === 3) {
      if (c.data !== n.data) c.data = n.data;
      return;
    }
    if (c.nodeType !== 1) return;
    var keep = KEEP[c.nodeName.toUpperCase()];
    var k;
    for (k = c.attributes.length - 1; k >= 0; k--) {
      var nm = c.attributes[k].name;
      if (nm !== keep && !n.hasAttribute(nm)) c.removeAttribute(nm);
    }
    for (k = 0; k < n.attributes.length; k++) {
      var a = n.attributes[k];
      if (c.getAttribute(a.name) !== a.value) c.setAttribute(a.name, a.value);
    }
    morphChildren(c, Array.prototype.slice.call(n.childNodes));
  }

  function mount(Component) {
    var tpl = document.getElementById('dc-tpl');
    var root = document.getElementById('dc-root');
    if (!tpl || !root) return;
    var inst = typeof Component === 'function' ? new Component({}) : new DCLogic({});
    if (!inst.state) inst.state = {};
    var ctx = { count: 0, handlers: {}, types: {} };
    var bound = {};
    var queued = false;

    function dispatch(type) {
      var key = 'data-dc-' + type;
      return function (e) {
        for (var el = e.target; el && el !== root; el = el.parentNode) {
          if (el.nodeType === 1 && el.hasAttribute(key)) {
            var fn = ctx.handlers[el.getAttribute(key)];
            if (fn) fn(e);
            return;
          }
        }
      };
    }

    function render() {
      var next = { count: 0, handlers: {}, types: {} };
      var vals = inst.renderVals() || {};
      var out = [];
      build(tpl.content, vals, next, out);
      ctx = next;
      morphChildren(root, out);
      for (var t in next.types) {
        if (!bound[t]) {
          bound[t] = true;
          root.addEventListener(t, dispatch(t));
        }
      }
    }

    inst.__update = function () {
      if (queued) return;
      queued = true;
      Promise.resolve().then(function () {
        queued = false;
        render();
        inst.componentDidUpdate(inst.props);
      });
    };

    render();
    inst.componentDidMount();
  }

  window.DCLogic = DCLogic;
  window.StreamableLogic = DCLogic;
  window.DCLite = { mount: mount };
})();
