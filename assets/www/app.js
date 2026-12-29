(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const LONG_PRESS_MS = 600;
  const NOTICE_MS = 9000;
  const PET_FRAME_MS = 50;

  // Lets the page be opened in a desktop browser, where every app is missing.
  const native = window.Native || {
    open: () => '{"ok":false,"detail":""}',
    openComponent: () => '{"ok":false,"detail":""}',
    openStore: () => '{"ok":false,"detail":""}',
    openApk: () => '{"ok":false,"detail":""}',
    openHomeChooser: () => '{"ok":false,"detail":""}',
    choose: () => {},
    apps: () => '[]',
    loadIcon: () => {},
    canTry: () => true,
    survived: () => {},
    refreshSound: () => {},
    setVolume: () => {},
    toggleMute: () => {},
    openPlayer: () => '{"ok":false,"detail":""}',
    mediaToggle: () => {},
    mediaNext: () => {},
    mediaForward: () => {},
    openMediaAccess: () => '{"ok":false,"detail":""}',
    checkUpdate: () => {},
    downloadUpdate: () => {},
    installUpdate: () => {},
    version: () => '',
  };

  function call(method, ...args) {
    try {
      return JSON.parse(native[method](...args)).ok;
    } catch (e) {
      return false;
    }
  }

  /* Clock */
  const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'long' });
  const day = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long' });
  let clockTimer;

  function tick() {
    const now = new Date();
    $('clock').textContent = $('mycar-clock').textContent =
      String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    $('weekday').textContent = $('mycar-weekday').textContent = weekday.format(now);
    $('day').textContent = $('mycar-day').textContent = day.format(now);
    clearTimeout(clockTimer);
    clockTimer = setTimeout(tick, 1000 - now.getMilliseconds());
  }

  /* Pet: plays the media in the pet folder, either videos or one sequence of frames */
  const pet = $('pet');
  const rings = document.querySelectorAll('.ring');
  const files = window.PET_FILES || [];
  const videos = files.filter((name) => /\.(webm|mp4)$/i.test(name));
  const frames = videos.length ? [] : files.map((name) => {
    const image = new Image();
    image.src = 'pet/' + name;
    return image;
  });
  let video = null;
  let car = null;
  let turn = null;

  // Old WebViews return nothing here instead of a promise.
  function playMuted(element) {
    const started = element.play();
    if (started) started.catch(() => {});
  }

  if (videos.length) {
    let current = 0;
    video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.loop = videos.length === 1;
    video.src = 'pet/' + videos[0];
    video.addEventListener('ended', () => {
      current = (current + 1) % videos.length;
      video.src = 'pet/' + videos[current];
      playMuted(video);
    });
    pet.append(video);
  } else if (frames.length) {
    pet.append(document.createElement('img'));
  }
  pet.hidden = !files.length;
  document.body.classList.toggle('has-pet', !!files.length);

  /* Themes: colours live in style.css, scenes in background.js */
  const THEMES = {
    neon: { name: 'Neon Noturno', lights: ['#22e6ff', '#ff2bd6', '#8f7bff'], turnSeconds: 14 },
    evo: { name: 'Preto Evolution', lights: ['#9dff00', '#eaffd0', '#7fae2c'], turnSeconds: 20 },
    ice: { name: 'Azul Gelo', lights: ['#74e8ff', '#acbeff', '#3a8cff'], turnSeconds: 24 },
    racing: { name: 'Vermelho Racing', lights: ['#ff2a1f', '#ff8a24', '#ff4a30'], turnSeconds: 4 },
  };
  const BEAT_SECONDS = 2.4;
  const PREVIEW_SECOND = 12.4;
  const sceneAllowed = native.canTry('background');
  // scenery stays when a weak GPU makes the scene of plain CSS take over; background is then null.
  const scenery = sceneAllowed ? window.Background.start($('bg')) : null;
  let background = scenery;
  let theme = localStorage.getItem('theme');
  if (!(theme in THEMES)) theme = 'neon';

  function setTheme(name) {
    theme = name;
    localStorage.setItem('theme', name);
    document.body.dataset.theme = name;
    if (window.PLAIN_STYLES) $('style').href = 'style-' + name + '.css';
    document.querySelectorAll('.theme-card').forEach((card) => card.classList.toggle('on', card.dataset.theme === name));
    $('calipers').style.opacity = 0;
    if (car) car.setLights(THEMES[name].lights);
    if (turn) turn.setTheme(name);
    restartPace();
    animate(performance.now() / 1000);
  }

  function openThemes() {
    closeNotice();
    closePanels();
    $('themes').hidden = false;
    if (!background) return;
    // One scene per task: compiling them all at once would freeze the screen for a moment.
    document.querySelectorAll('.theme-card canvas:not(.drawn)').forEach((preview, i) => {
      setTimeout(() => {
        background.draw(preview.parentNode.dataset.theme, PREVIEW_SECOND);
        preview.getContext('2d').drawImage($('bg'), 0, 0, preview.width, preview.height);
        preview.classList.add('drawn');
        background.draw(theme, performance.now() / 1000);
      }, 60 * (i + 1));
    });
  }

  Object.keys(THEMES).forEach((name) => {
    const card = document.createElement('button');
    const preview = document.createElement('canvas');
    card.className = 'theme-card';
    card.dataset.theme = name;
    preview.width = 320;
    preview.height = 180;
    card.append(preview, THEMES[name].name);
    card.addEventListener('click', () => setTheme(name));
    $('theme-cards').append(card);
  });
  $('theme').addEventListener('click', openThemes);
  $('mycar-theme').addEventListener('click', openThemes);
  $('themes-close').addEventListener('click', closePanels);

  /* Screens: the one left open is the one that comes back, even after the head unit restarts */
  function showScreen(name) {
    localStorage.setItem('screen', name);
    closeNotice();
    closePanels();
    $('mycar').hidden = name !== 'mycar';
    document.body.classList.toggle('on-mycar', name === 'mycar');
    if (name !== 'mycar' && car) car.redraw();
  }
  $('to-mycar').addEventListener('click', () => showScreen('mycar'));
  $('to-home').addEventListener('click', () => showScreen('home'));

  /*
   * Animation: one loop moves everything. The first level comes from the measured cost of one scene; after
   * that only a lasting stutter lowers it, and a steady pace raises it again.
   */
  const QUALITY = [
    { scale: 1, frameMs: 1000 / 60 },
    { scale: .75, frameMs: 1000 / 60 },
    { scale: .75, frameMs: 1000 / 30 },
    { scale: .5, frameMs: 1000 / 30 },
    { scale: 0, frameMs: 1000 / 30 },
  ];
  const WEAKEST = QUALITY.length - 1;
  const WEAK = 3;
  // Share of a frame that the background may take; the rest is for the car and the page.
  const SCENE_SHARE = .42;
  const PACE_WINDOW_MS = 2000;
  const SETTLE_MS = 2500;
  const SLOW = 1.4;
  const RAISE_PROOF_MS = 15000;
  const MAX_RAISE_WAIT_MS = 16 * 60 * 1000;
  let quality = WEAKEST;
  let frameRequest = 0;
  let lastFrame = 0;
  let pace = { frames: 0, total: 0, slow: 0 };
  let paceFrom = 0;
  let levelSince = 0;
  let raisedAt = -RAISE_PROOF_MS;
  let raiseWait = 20000;
  let carLoading = false;

  // Whatever has just started is still compiling and loading, which says nothing about the GPU.
  function restartPace() {
    pace = { frames: 0, total: 0, slow: 0 };
    paceFrom = performance.now() + SETTLE_MS;
  }

  function setQuality(level) {
    quality = level;
    levelSince = performance.now();
    background = QUALITY[level].scale ? scenery : null;
    if (background) background.setScale(QUALITY[level].scale);
    $('bg').hidden = !background;
    document.body.classList.toggle('plain-scene', !background);
    document.body.dataset.quality = level;
    restartPace();
  }

  function pickQuality() {
    if (!scenery) return WEAKEST;
    const cost = scenery.cost(theme);
    const level = QUALITY.findIndex((option) => cost * option.scale * option.scale <= option.frameMs * SCENE_SHARE);
    console.info('background costs ' + cost.toFixed(1) + ' ms, starting at quality ' + level);
    return level;
  }

  function checkPace(now, gap) {
    if (!scenery || carLoading || now < paceFrom) return;
    // Capped so that one long stop does not count as a slow GPU.
    pace.total += Math.min(gap, 250);
    pace.frames++;
    if (pace.total < PACE_WINDOW_MS) return;
    const average = pace.total / pace.frames;
    const slow = average > QUALITY[quality].frameMs * SLOW ? pace.slow + 1 : 0;
    pace = { frames: 0, total: 0, slow };
    if (slow === 2 && quality < WEAKEST) {
      if (now - raisedAt < RAISE_PROOF_MS) raiseWait = Math.min(raiseWait * 2, MAX_RAISE_WAIT_MS);
      setQuality(quality + 1);
      console.info('quality lowered to ' + quality + ', frames took ' + average.toFixed(1) + ' ms');
    } else if (!slow && quality > 0 && now - levelSince > raiseWait) {
      setQuality(quality - 1);
      raisedAt = now;
      console.info('quality raised to ' + quality);
    }
  }

  function animate(seconds) {
    if (background) background.draw(theme, seconds);
    if (frames.length) {
      const image = frames[Math.floor(seconds * 1000 / PET_FRAME_MS) % frames.length];
      if (image.complete) pet.firstChild.src = image.src;
    }
    if (!$('mycar').hidden) return;
    if (turn) turn.draw(seconds, quality < WEAK);
    else if (car && quality < WEAK) car.sway(seconds);
    const angle = seconds / THEMES[theme].turnSeconds * 360;
    rings[0].style.transform = 'rotate(' + angle % 360 + 'deg)';
    rings[1].style.transform = 'scale(.9) rotate(' + (-angle * .64) % 360 + 'deg)';
    // Same beat as the honeycomb in background.js.
    if (theme === 'evo') $('calipers').style.opacity = .12 + .88 * Math.exp(-3.2 * (seconds / BEAT_SECONDS % 1));
  }

  function onFrame(now) {
    frameRequest = requestAnimationFrame(onFrame);
    const gap = now - lastFrame;
    // The margin keeps the rate steady when the screen refreshes a little early.
    if (gap < QUALITY[quality].frameMs - 6) return;
    lastFrame = now;
    checkPace(now, gap);
    animate(now / 1000);
  }

  function play() {
    if (frameRequest || !$('drawer').hidden) return;
    restartPace();
    lastFrame = performance.now();
    frameRequest = requestAnimationFrame(onFrame);
    if (video) playMuted(video);
    showClip();
  }

  function pause() {
    cancelAnimationFrame(frameRequest);
    frameRequest = 0;
    if (video) video.pause();
    clip.pause();
  }

  /* Car */
  const COLORS = ['#f4f5f7', '#c3c8d0', '#6d737d', '#24272d', '#08090b', '#b3101c', '#6b0f1a', '#1546b0',
    '#0b1f4d', '#e2571b', '#e8b90c', '#1c6b45'];
  const CAR_PROOF_MS = 3000;
  let carColor = localStorage.getItem('car-color') || COLORS[4];

  function loadScript(path) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = path;
      script.onload = resolve;
      script.onerror = () => reject(new Error(path));
      document.body.append(script);
    });
  }

  function carFailed(error) {
    carLoading = false;
    console.error('car failed: ' + error);
    car = null;
    native.survived('car');
    showPictures();
  }

  function showPictures() {
    if (turn) return;
    document.body.classList.add('car-still');
    $('car-status').hidden = true;
    loadScript('car/turn/spots.js').then(() => {
      turn = window.Turn.start($('car-turn'), placeCalipers);
      turn.setTheme(theme);
      turn.setColor(carColor);
    });
  }

  // Measuring the page on every frame would force a new layout each time.
  let carBox = null;
  window.addEventListener('resize', () => { carBox = null; });

  function placeCalipers(spots) {
    if (theme !== 'evo') return;
    const glows = $('calipers').children;
    if (!carBox) carBox = { left: $('car').offsetLeft, top: $('car').offsetTop, size: $('car').clientWidth };
    spots.forEach((spot, i) => {
      glows[i].style.transform = 'translate(' + (carBox.left + spot.x * carBox.size) + 'px,'
        + (carBox.top + spot.y * carBox.size) + 'px) scale(' + spot.scale + ')';
      glows[i].style.opacity = spot.strength;
    });
  }

  function startCar() {
    // The drivers next to old WebViews often crash on the 3D car, and take the whole app with them.
    const chrome = /Chrome\/(\d+)/.exec(navigator.userAgent);
    if (quality === WEAKEST || !chrome || +chrome[1] < 80 || !native.canTry('car')) {
      showPictures();
      return;
    }
    carLoading = true;
    Promise.all([loadScript('car/model.js'), loadScript('car/car.js')]).then(() => {
      car = window.Car.start($('car'), {
        color: carColor,
        lights: THEMES[theme].lights,
        onView: placeCalipers,
        onReady: () => {
          $('car-status').hidden = true;
          carLoading = false;
          restartPace();
          setTimeout(() => native.survived('car'), CAR_PROOF_MS);
        },
        onError: carFailed,
      });
    }).catch(carFailed);
  }

  function toHsl(hex) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.substr(i, 2), 16) / 255);
    const max = Math.max(r, g, b);
    const range = max - Math.min(r, g, b);
    const light = max - range / 2;
    if (!range) return [0, 0, light * 100];
    const hue = max === r ? (g - b) / range + 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
    return [hue * 60 % 360, range / (1 - Math.abs(2 * light - 1)) * 100, light * 100];
  }

  function toHex(hue, saturation, light) {
    const amount = saturation / 100 * Math.min(light / 100, 1 - light / 100);
    return '#' + [0, 8, 4].map((n) => {
      const k = (n + hue / 30) % 12;
      const value = light / 100 - amount * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(value * 255).toString(16).padStart(2, '0');
    }).join('');
  }

  function setCarColor(hex, fromSlider) {
    carColor = hex;
    localStorage.setItem('car-color', hex);
    $('color-dot').style.background = hex;
    if (car) car.setColor(hex);
    if (turn) turn.setColor(hex);
    document.querySelectorAll('#swatches button').forEach((swatch) => {
      swatch.classList.toggle('on', swatch.dataset.color === hex);
    });
    if (!fromSlider) {
      const [hue, , light] = toHsl(hex);
      $('hue').value = hue;
      $('light').value = light;
    }
  }

  function closePanels() {
    $('menu').hidden = true;
    $('palette').hidden = true;
    $('themes').hidden = true;
  }

  COLORS.forEach((hex) => {
    const swatch = document.createElement('button');
    swatch.dataset.color = hex;
    swatch.style.background = hex;
    swatch.addEventListener('click', () => setCarColor(hex));
    $('swatches').append(swatch);
  });
  $('hue').addEventListener('input', () => {
    // Greys, black and white have no hue to turn, so they first become a real colour.
    const light = Math.min(75, Math.max(15, +$('light').value));
    $('light').value = light;
    setCarColor(toHex(+$('hue').value, Math.max(70, toHsl(carColor)[1]), light), true);
  });
  $('light').addEventListener('input', () => {
    setCarColor(toHex(+$('hue').value, toHsl(carColor)[1], +$('light').value), true);
  });
  $('color').addEventListener('click', () => {
    closeNotice();
    closePanels();
    $('palette').hidden = false;
  });
  $('palette-close').addEventListener('click', closePanels);
  $('zoom-in').addEventListener('click', () => car && car.zoomBy(1.25));
  $('zoom-out').addEventListener('click', () => car && car.zoomBy(0.8));

  /* Quick settings */
  $('menu-open').addEventListener('click', () => {
    const open = $('menu').hidden;
    closeNotice();
    closePanels();
    $('menu').hidden = !open;
  });
  document.addEventListener('pointerdown', (event) => {
    if (!$('menu').contains(event.target) && !$('menu-open').contains(event.target)) $('menu').hidden = true;
  });

  /* Notice */
  const INSTALLABLE = {
    waze: {
      missing: 'O Waze ainda não está nesta central. Instale pela Play Store ou por APK.',
      noStore: 'Não achei a Play Store aqui. Use “Baixar APK” ou a loja da própria central.',
      apk: true,
    },
    youtube: {
      missing: 'O YouTube ainda não está nesta central. Instale pela Play Store ou por APK.',
      noStore: 'Não achei a Play Store aqui. Use “Baixar APK” ou a loja da própria central.',
      apk: true,
    },
    whatsapp: {
      missing: 'O WhatsApp ainda não está nesta central. Instale e conecte com o QR code.',
      noStore: 'Não achei a Play Store aqui. Use “Baixar APK”, que abre o site oficial do WhatsApp.',
      apk: true,
    },
    shiftpower: {
      missing: 'O ShiftPower ainda não está nesta central. Instale o app oficial, da Faaftech.',
      noStore: 'Não achei a Play Store aqui. Na loja da central, procure “ShiftPower”, da Faaftech Tecnologia.',
    },
  };
  let noticeTimer;
  let noticeSlot = null;
  let noticeAction = null;

  function notify(text, slot, installable) {
    const app = INSTALLABLE[slot];
    noticeSlot = slot || null;
    $('notice-text').textContent = text;
    $('notice-pick').hidden = !slot;
    $('notice-install').hidden = !installable;
    $('notice-apk').hidden = !(app && app.apk);
    $('notice-action').hidden = true;
    $('notice').hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(closeNotice, NOTICE_MS);
  }

  function offer(text, label, action) {
    notify(text);
    noticeAction = action;
    $('notice-action').textContent = label;
    $('notice-action').hidden = false;
  }

  function closeNotice() {
    $('notice').hidden = true;
  }

  /* Volume: the finger moves the bar freely, the head unit only has a few steps */
  let volume = { level: 0, max: 15, fixed: false };
  let slidingFinger = null;

  function showVolume(part) {
    const share = part === undefined ? volume.level / volume.max : part;
    const muted = !volume.level;
    $('volume-fill').style.height = share * 100 + '%';
    $('volume-text').textContent = $('menu-volume').textContent = Math.round(share * 100) + '%';
    $('volume').classList.toggle('muted', muted);
    $('volume').classList.toggle('fixed', volume.fixed);
    $('media-mute').classList.toggle('on', muted);
  }

  function slideTo(event) {
    const box = $('volume-track').getBoundingClientRect();
    const part = Math.min(1, Math.max(0, (box.bottom - event.clientY) / box.height));
    const level = Math.round(part * volume.max);
    if (level !== volume.level) {
      volume.level = level;
      native.setVolume(level);
    }
    showVolume(part);
  }

  function endSlide(event) {
    if (event.pointerId !== slidingFinger) return;
    slidingFinger = null;
    $('volume').classList.remove('sliding');
    showVolume();
  }

  function volumeIsFixed() {
    if (volume.fixed) notify('Esta central só muda o volume pelos botões dela.');
    return volume.fixed;
  }

  function stepVolume(steps) {
    if (volumeIsFixed()) return;
    volume.level = Math.min(volume.max, Math.max(0, volume.level + steps * Math.max(1, Math.round(volume.max / 15))));
    native.setVolume(volume.level);
    showVolume();
  }
  $('volume-down').addEventListener('click', () => stepVolume(-1));
  $('volume-up').addEventListener('click', () => stepVolume(1));

  $('volume').addEventListener('pointerdown', (event) => {
    if (slidingFinger !== null || volumeIsFixed()) return;
    slidingFinger = event.pointerId;
    $('volume').setPointerCapture(event.pointerId);
    $('volume').classList.add('sliding');
    slideTo(event);
  });
  $('volume').addEventListener('pointermove', (event) => {
    if (event.pointerId === slidingFinger) slideTo(event);
  });
  $('volume').addEventListener('pointerup', endSlide);
  $('volume').addEventListener('pointercancel', endSlide);
  $('media-mute').addEventListener('click', () => native.toggleMute());

  /* What is playing */
  let media = { allowed: true };

  function showMedia() {
    let title = media.title;
    let detail = media.artist || media.app;
    if (!title) {
      title = media.playing ? 'Tocando agora' : 'Nada tocando';
      detail = media.playing ? media.app : '';
      if (!media.allowed) {
        title = 'Som do carro';
        detail = 'Toque para mostrar a música';
      }
    }
    $('media-title').textContent = title;
    $('media-artist').textContent = detail || '';
    $('media').classList.toggle('playing', !!media.playing);
    showClip();
  }

  // The video a player shares, always muted: the sound keeps coming from the player.
  const clip = $('media-clip');
  const CLIP_DRIFT_SECONDS = 1.5;
  let brokenClip = null;

  function showClip() {
    // WebViews without WebGL, always at the weakest level, paint the video black.
    const address = media.clip && media.clip !== brokenClip && quality < WEAK ? media.clip : '';
    clip.hidden = !address;
    if (clip.dataset.address !== address) {
      clip.dataset.address = address;
      clip.classList.remove('on');
      if (address) clip.src = address;
      else clip.removeAttribute('src');
      clip.load();
    }
    if (!address) return;
    clip.muted = true;
    followPlayer();
    if (media.playing && frameRequest) playMuted(clip);
    else clip.pause();
  }

  function followPlayer() {
    const seconds = (media.position + (media.playing ? performance.now() - media.at : 0)) / 1000;
    if (clip.readyState && Math.abs(clip.currentTime - seconds) > CLIP_DRIFT_SECONDS) clip.currentTime = seconds;
  }
  clip.addEventListener('loadedmetadata', followPlayer);
  // Until there is a picture the cover stays alone.
  clip.addEventListener('timeupdate', () => {
    if (clip.dataset.address && clip.readyState > 1) clip.classList.add('on');
  });
  clip.addEventListener('error', () => {
    if (!clip.dataset.address) return;
    brokenClip = clip.dataset.address;
    showClip();
  });

  $('media-info').addEventListener('click', () => {
    if (media.allowed) return;
    offer('Para mostrar o nome da música, ligue “Tela do carro” na próxima tela.', 'Continuar', () => {
      if (!call('openMediaAccess')) notify('Esta central não tem a tela dessa permissão. Os botões funcionam sem ela.');
    });
  });
  $('media-toggle').addEventListener('click', () => native.mediaToggle());
  $('media-forward').addEventListener('click', () => native.mediaForward());
  $('media-next').addEventListener('click', () => native.mediaNext());

  /* Updates: looked for twice a day, but only a tap downloads. That same tap also opens the installer. */
  const UPDATE_EVERY_MS = 12 * 60 * 60 * 1000;
  const UPDATE_TIMER_MS = 60 * 60 * 1000;
  const UPDATE_DELAY_MS = 20000;
  const UPDATE_ANSWERS = {
    current: 'Você já tem a versão mais nova.',
    none: 'Ainda não há nenhuma versão publicada.',
    offline: 'Não consegui verificar. Confira a internet da central.',
    interrupted: 'O download parou no meio. Tente de novo.',
    refused: 'O arquivo baixado não passou na verificação e foi apagado.',
    cancelled: 'Atualização cancelada.',
    failed: 'Não consegui instalar a atualização.',
  };
  let updateAsked = false;
  let updating = false;
  let update = null;

  function checkUpdate(asked) {
    updateAsked = asked;
    if (asked) notify('Procurando atualização…');
    native.checkUpdate();
  }

  function startUpdate() {
    updateAsked = true;
    updating = true;
    if (update.state === 'ready') {
      native.installUpdate();
    } else {
      notify('Baixando a versão ' + update.version + '…');
      native.downloadUpdate();
    }
  }

  function checkUpdateIfDue() {
    const age = Date.now() - (+localStorage.getItem('update-checked') || 0);
    // A negative age means that the clock of the head unit went back.
    if (age < 0 || age > UPDATE_EVERY_MS) checkUpdate(false);
  }

  window.onUpdate = (state, version, percent) => {
    if (state === 'current' || state === 'available') localStorage.setItem('update-checked', Date.now());
    if (state === 'available' || state === 'ready') {
      update = { state, version };
      $('update').classList.add('on');
      $('menu-open').classList.add('on');
      $('update-text').textContent = 'Atualizar para ' + version;
    }
    if (state === 'downloading') {
      notify('Baixando a versão ' + version + '… ' + percent + '%');
    } else if (state === 'ready' && updating) {
      closeNotice();
      native.installUpdate();
    } else if (state === 'available' || state === 'ready') {
      offer('A versão ' + version + ' está disponível.', 'Atualizar', startUpdate);
    } else {
      updating = false;
      if (updateAsked) notify(UPDATE_ANSWERS[state]);
    }
  };
  $('update').addEventListener('click', () => {
    closePanels();
    if (update) startUpdate();
    else checkUpdate(true);
  });

  /* Drawer: opens apps, or picks the app a button should open */
  let picking = null;
  const icons = {};

  function slotName(slot) {
    const button = document.querySelector('[data-slot="' + slot + '"]');
    return button.getAttribute('aria-label') || button.querySelector('b').textContent;
  }

  function openDrawer(slot) {
    picking = slot || null;
    closeNotice();
    closePanels();
    $('drawer-title').textContent = picking ? 'Qual app o botão ' + slotName(picking) + ' abre?' : 'Apps';
    $('home-chooser').hidden = !!picking;
    $('auto-choice').hidden = !picking;
    $('drawer').hidden = false;
    pause();
    fillDrawer();
    $('grid').scrollTop = 0;
  }

  function closeDrawer() {
    $('drawer').hidden = true;
    picking = null;
    play();
  }

  function fillDrawer() {
    let apps = [];
    try {
      apps = JSON.parse(native.apps());
    } catch (e) {
      apps = [];
    }
    const grid = $('grid');
    grid.textContent = '';
    if (!apps.length) {
      grid.textContent = 'Nenhum app encontrado.';
      return;
    }
    apps.forEach((app) => {
      const button = document.createElement('button');
      const icon = document.createElement('img');
      const label = document.createElement('span');
      button.className = 'app';
      icon.alt = '';
      label.textContent = app.label;
      button.append(icon, label);
      button.addEventListener('click', () => pickApp(app));
      grid.append(button);
      icon.dataset.component = app.component;
      if (icons[app.component]) icon.src = icons[app.component];
      else native.loadIcon(app.component);
    });
  }

  function pickApp(app) {
    if (picking) {
      const slot = picking;
      native.choose(slot, app.component);
      closeDrawer();
      notify('O botão ' + slotName(slot) + ' agora abre ' + app.label + '.');
    } else if (!call('openComponent', app.component)) {
      notify('Não consegui abrir ' + app.label + '.');
    }
  }

  /* Buttons */
  document.querySelectorAll('[data-slot]').forEach((tile) => {
    const slot = tile.dataset.slot;
    let holdTimer;
    let held = false;
    const cancelHold = () => clearTimeout(holdTimer);

    tile.addEventListener('pointerdown', () => {
      held = false;
      cancelHold();
      holdTimer = setTimeout(() => {
        held = true;
        openDrawer(slot);
      }, LONG_PRESS_MS);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((type) => tile.addEventListener(type, cancelHold));
    tile.addEventListener('click', () => {
      if (held) {
        held = false;
        return;
      }
      closeNotice();
      if (slot === 'music' && call('openPlayer')) return;
      if (!call('open', slot)) {
        const app = INSTALLABLE[slot];
        notify(app ? app.missing : 'Não achei o app de ' + slotName(slot) + ' nesta central.', slot, !!app);
      }
    });
  });

  $('apps').addEventListener('click', () => openDrawer());
  $('mycar-apps').addEventListener('click', () => openDrawer());
  $('drawer-close').addEventListener('click', closeDrawer);
  $('home-chooser').addEventListener('click', () => {
    if (!call('openHomeChooser')) notify('Não consegui abrir essa configuração.');
  });
  $('auto-choice').addEventListener('click', () => {
    const slot = picking;
    native.choose(slot, '');
    closeDrawer();
    notify('O botão ' + slotName(slot) + ' voltou ao automático.');
  });
  $('notice-close').addEventListener('click', closeNotice);
  $('notice-install').addEventListener('click', () => {
    const slot = noticeSlot;
    closeNotice();
    if (!call('openStore', slot)) notify(INSTALLABLE[slot].noStore, slot);
  });
  $('notice-apk').addEventListener('click', () => {
    const slot = noticeSlot;
    closeNotice();
    if (!call('openApk', slot)) notify('Não achei um navegador nesta central para baixar o APK.');
  });
  $('notice-action').addEventListener('click', () => {
    closeNotice();
    noticeAction();
  });
  $('notice-pick').addEventListener('click', () => openDrawer(noticeSlot));
  document.addEventListener('contextmenu', (event) => event.preventDefault());

  /* Called by MainActivity */
  window.onBack = () => {
    if (!$('notice').hidden) closeNotice();
    else if (!$('menu').hidden || !$('palette').hidden || !$('themes').hidden) closePanels();
    else closeDrawer();
  };
  window.onHomePressed = () => {
    closeNotice();
    closePanels();
    closeDrawer();
  };
  window.onAppsChanged = () => {
    if (!$('drawer').hidden) fillDrawer();
  };
  window.onVolume = (json) => {
    if (slidingFinger !== null) return;
    volume = JSON.parse(json);
    showVolume();
  };
  window.onMedia = (json) => {
    media = JSON.parse(json);
    media.at = performance.now();
    showMedia();
  };
  window.onCover = (data) => {
    $('media').classList.toggle('has-cover', !!data);
    $('media-cover').style.backgroundImage = data ? 'url(' + data + ')' : '';
  };
  window.onShown = () => {
    tick();
    native.refreshSound();
    play();
    if (car) car.redraw();
  };
  window.onHidden = () => {
    pause();
    // Leaving for another app before the car is ready is not a crash.
    if (!document.body.classList.contains('car-still')) native.survived('car');
  };
  window.onIcon = (component, data) => {
    icons[component] = data;
    document.querySelectorAll('.app img').forEach((icon) => {
      if (icon.dataset.component === component) icon.src = data;
    });
  };

  $('version').textContent = native.version();
  tick();
  setQuality(pickQuality());
  setTheme(theme);
  showScreen(localStorage.getItem('screen') || 'home');
  play();
  setCarColor(carColor);
  showVolume();
  native.refreshSound();
  if (background) background.flush();
  if (sceneAllowed) native.survived('background');
  // Leaves the buttons usable before the heavy part starts.
  setTimeout(startCar, 100);
  setTimeout(checkUpdateIfDue, UPDATE_DELAY_MS);
  setInterval(checkUpdateIfDue, UPDATE_TIMER_MS);
})();
