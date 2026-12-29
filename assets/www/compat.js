// Fills in what WebViews from Android 5 to 8 lack. Newer ones skip every part.
(function () {
  'use strict';

  // No CSS variables: app.js then loads the plain style sheet of each theme.
  window.PLAIN_STYLES = !(window.CSS && CSS.supports && CSS.supports('color', 'var(--a)'));

  function add(target, name, value) {
    if (!target[name]) Object.defineProperty(target, name, { value: value, configurable: true, writable: true });
  }

  add(Element.prototype, 'append', function () {
    for (let i = 0; i < arguments.length; i++) {
      const item = arguments[i];
      this.appendChild(item instanceof Node ? item : document.createTextNode(item));
    }
  });
  add(NodeList.prototype, 'forEach', Array.prototype.forEach);
  add(Array.prototype, 'includes', function (item) { return this.indexOf(item) !== -1; });
  add(Array, 'from', function (list, change) {
    const result = [];
    if (list && typeof list.forEach === 'function') list.forEach((item) => result.push(item));
    else for (let i = 0; i < list.length; i++) result.push(list[i]);
    return change ? result.map((item, i) => change(item, i)) : result;
  });
  add(Object, 'values', (object) => Object.keys(object).map((key) => object[key]));
  add(Object, 'entries', (object) => Object.keys(object).map((key) => [key, object[key]]));
  add(Object, 'assign', function (target) {
    for (let i = 1; i < arguments.length; i++) {
      const source = arguments[i];
      if (source) Object.keys(source).forEach((key) => { target[key] = source[key]; });
    }
    return target;
  });
  add(String.prototype, 'padStart', function (length, fill) {
    let text = String(this);
    while (text.length < length) text = fill + text;
    return text;
  });

  function fill(value, start, end) {
    const last = end === undefined ? this.length : end;
    for (let i = start || 0; i < last; i++) this[i] = value;
    return this;
  }
  add(Array.prototype, 'fill', fill);
  [Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array]
    .forEach((Type) => {
      add(Type.prototype, 'fill', fill);
      add(Type.prototype, 'slice', function (start, end) { return new Type(this.subarray(start || 0, end === undefined ? this.length : end)); });
      add(Type, 'from', (list) => new Type(Array.from(list)));
    });

  if (window.PointerEvent) return;
  // Pointer events made from touches. A touch keeps its first target, like a captured pointer.
  add(Element.prototype, 'setPointerCapture', () => {});
  const NAMES = { touchstart: 'pointerdown', touchmove: 'pointermove', touchend: 'pointerup', touchcancel: 'pointercancel' };
  Object.keys(NAMES).forEach((type) => {
    document.addEventListener(type, (event) => {
      for (let i = 0; i < event.changedTouches.length; i++) {
        const touch = event.changedTouches[i];
        const pointer = new Event(NAMES[type], { bubbles: true });
        pointer.pointerId = touch.identifier;
        pointer.clientX = touch.clientX;
        pointer.clientY = touch.clientY;
        touch.target.dispatchEvent(pointer);
      }
    }, true);
  });
})();
