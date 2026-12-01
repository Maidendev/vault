/* Minimal renderer for the exported Maiden Vault design screens.
   Supports {{ path }} holes, data-if / data-for templates, onX handlers and setState. */
(function () {
  function lookup(scope, path) {
    path = path.trim();
    if (path === 'true') return true;
    if (path === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
    return path.split('.').reduce(function (v, k) { return v == null ? undefined : v[k]; }, scope);
  }
  var HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  var WHOLE = /^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/;
  function interp(str, scope) {
    return str.replace(HOLE, function (_, p) { var v = lookup(scope, p); return v == null ? '' : String(v); });
  }
  function processChildren(parent, scope) {
    Array.prototype.slice.call(parent.childNodes).forEach(function (n) { processNode(n, scope); });
  }
  function processNode(node, scope) {
    if (node.nodeType === 3) {
      if (node.nodeValue.indexOf('{{') !== -1) node.nodeValue = interp(node.nodeValue, scope);
      return;
    }
    if (node.nodeType !== 1) return;
    if (node.tagName === 'TEMPLATE' && node.hasAttribute('data-if')) {
      var m = WHOLE.exec(node.getAttribute('data-if'));
      var frag = document.createDocumentFragment();
      if (m && lookup(scope, m[1])) {
        var c = node.content.cloneNode(true);
        processChildren(c, scope);
        frag.appendChild(c);
      }
      node.parentNode.replaceChild(frag, node);
      return;
    }
    if (node.tagName === 'TEMPLATE' && node.hasAttribute('data-for')) {
      var lm = WHOLE.exec(node.getAttribute('data-for'));
      var list = (lm && lookup(scope, lm[1])) || [];
      var as = node.getAttribute('data-as') || 'item';
      var out = document.createDocumentFragment();
      list.forEach(function (item, i) {
        var s = Object.create(scope); s[as] = item; s.$index = i;
        var c = node.content.cloneNode(true);
        processChildren(c, s);
        out.appendChild(c);
      });
      node.parentNode.replaceChild(out, node);
      return;
    }
    Array.prototype.slice.call(node.attributes).forEach(function (a) {
      if (a.value.indexOf('{{') === -1) return;
      var whole = WHOLE.exec(a.value);
      if (/^on/i.test(a.name) && whole) {
        var fn = lookup(scope, whole[1]);
        node.removeAttribute(a.name);
        if (typeof fn === 'function') node.addEventListener(a.name.slice(2).toLowerCase(), fn);
        return;
      }
      node.setAttribute(a.name, interp(a.value, scope));
    });
    if (node.tagName === 'TEMPLATE') return;
    processChildren(node, scope);
  }
  window.DCLogic = function DCLogic(props) { this.props = props || {}; this.state = {}; };
  window.DCLogic.prototype.setState = function (patch) { Object.assign(this.state, patch); window.__dcRender(); };
  window.DCLogic.prototype.forceUpdate = function () { window.__dcRender(); };
  window.__dcBoot = function (Component) {
    var comp = new Component({});
    var tpl = document.getElementById('dc-template');
    var root = document.getElementById('dc-root');
    window.__dcRender = function () {
      var frag = tpl.content.cloneNode(true);
      processChildren(frag, comp.renderVals());
      root.replaceChildren(frag);
    };
    window.__dcRender();
  };
})();
