(function () {
  'use strict';

  const screen = document.getElementById('screen');
  const buttons = Array.from(document.querySelectorAll('[data-pick]'));
  let wanted = 'neon';

  function pick(button) {
    const theme = button.dataset.pick;
    const picture = new Image();
    wanted = theme;
    buttons.forEach((other) => other.setAttribute('aria-pressed', other === button));
    picture.onload = () => {
      // A slower picture of an earlier tap must not win.
      if (wanted !== theme) return;
      screen.src = picture.src;
      screen.alt = 'Tela inicial no tema ' + button.textContent;
      document.documentElement.dataset.theme = theme;
    };
    picture.src = 'site/' + theme + '.webp';
  }
  buttons.forEach((button) => button.addEventListener('click', () => pick(button)));

  // The address the app itself asks for updates. Without an answer the text of the page stays.
  fetch('https://api.github.com/repos/lucasdcorrea1/car-launcher/releases/latest')
    .then((answer) => (answer.ok ? answer.json() : Promise.reject(answer.status)))
    .then((release) => {
      const apk = release.assets.find((asset) => asset.name === 'Lancer.apk');
      if (!apk) return;
      document.querySelector('[data-version]').textContent = release.tag_name.replace(/^v/, '');
      document.querySelector('[data-size]').textContent = Math.round(apk.size / 1e6) + ' MB';
    })
    .catch(() => {});
})();
