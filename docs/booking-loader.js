(function () {
  'use strict';
  var loader = document.currentScript;
  var legacy = !window.CSS || !CSS.supports('font-size', 'clamp(16px, 3vw, 36px)') ||
    typeof Element.prototype.replaceChildren !== 'function';
  var script = document.createElement('script');
  if (legacy) {
    document.documentElement.classList.add('pk-legacy');
    var stylesheet = document.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.href = './legacy-ipad.css?v=1';
    document.head.appendChild(stylesheet);
    script.src = loader.getAttribute('data-legacy');
  } else {
    script.type = 'module';
    script.src = loader.getAttribute('data-modern');
  }
  document.head.appendChild(script);
}());
