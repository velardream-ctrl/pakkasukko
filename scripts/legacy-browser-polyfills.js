/* Loaded inside the legacy bundle, never on current browsers. */
(function () {
  if (!Element.prototype.replaceChildren) {
    Element.prototype.replaceChildren = function () {
      while (this.firstChild) this.removeChild(this.firstChild);
      for (var i = 0; i < arguments.length; i++) {
        var item = arguments[i];
        this.appendChild(item instanceof Node ? item : this.ownerDocument.createTextNode(String(item)));
      }
    };
  }
  if (!Object.hasOwn) {
    Object.defineProperty(Object, 'hasOwn', {configurable:true,writable:true,value:function (value, key) {
      if (value === null || value === undefined) throw new TypeError('Expected object');
      return Object.prototype.hasOwnProperty.call(value, key);
    }});
  }
  if (!Object.fromEntries) {
    Object.fromEntries = function (entries) {
      var result = {};
      for (var entry of entries) {
        Object.defineProperty(result, entry[0], {value:entry[1], writable:true, enumerable:true, configurable:true});
      }
      return result;
    };
  }
  if (!Array.prototype.flatMap) {
    Object.defineProperty(Array.prototype, 'flatMap', {configurable:true,writable:true,value:function (fn, ctx) {
      var result = [];
      this.forEach(function (item, i, arr) {
        var value = fn.call(ctx, item, i, arr);
        if (Array.isArray(value)) result.push.apply(result, value); else result.push(value);
      });
      return result;
    }});
  }
}());
