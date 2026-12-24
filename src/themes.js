// Shared by the main process (validation) and Artemis's trusted pages (rendering).
(function (root) {
  const COLOR_PRESETS = {
    graphite: '#c8c8ce',
    blue: '#007aff',
    purple: '#af52de',
    pink: '#ff2d55',
    red: '#ff3b30',
    orange: '#ff9500',
    yellow: '#ffcc00',
    green: '#34c759'
  };

  const stars = [
    'radial-gradient(1.2px 1.2px at 12% 18%, #fff, transparent)',
    'radial-gradient(1px 1px at 28% 62%, #fff, transparent)',
    'radial-gradient(1.4px 1.4px at 46% 12%, #fff, transparent)',
    'radial-gradient(1px 1px at 63% 38%, #fff, transparent)',
    'radial-gradient(1.2px 1.2px at 81% 14%, #fff, transparent)',
    'radial-gradient(1px 1px at 90% 52%, #fff, transparent)',
    'radial-gradient(1px 1px at 7% 78%, #fff, transparent)',
    'radial-gradient(1.3px 1.3px at 72% 82%, #fff, transparent)'
  ].join(', ');

  // Each gallery theme pairs a New Tab background with the frame color Artemis picks for it.
  const GALLERY = [
    {
      id: 'aurora', name: 'Aurora', color: '#2fb39a', dark: true,
      background: 'radial-gradient(60% 50% at 20% 25%, #3fe0b0, transparent 70%), radial-gradient(50% 60% at 80% 20%, #7b5cff, transparent 70%), radial-gradient(70% 60% at 60% 95%, #0f6e8c, transparent 70%), linear-gradient(160deg, #061826, #0b1f3a 55%, #10122b)'
    },
    {
      id: 'ocean', name: 'Ocean', color: '#1e7fd8', dark: true,
      background: 'radial-gradient(70% 60% at 15% 85%, #00c6ff, transparent 65%), radial-gradient(60% 55% at 85% 20%, #0052d4, transparent 70%), radial-gradient(40% 40% at 50% 45%, rgba(101,199,247,.65), transparent 70%), linear-gradient(180deg, #021b3a, #013a63)'
    },
    {
      id: 'sunset', name: 'Sunset', color: '#ff6f61', dark: true,
      background: 'radial-gradient(60% 55% at 50% 105%, #ffb347, transparent 70%), radial-gradient(70% 60% at 12% 70%, #ff5f6d, transparent 70%), radial-gradient(60% 60% at 88% 30%, #8e2de2, transparent 70%), linear-gradient(180deg, #2b1055, #5b2a6e)'
    },
    {
      id: 'forest', name: 'Forest', color: '#3f9b54', dark: true,
      background: 'radial-gradient(60% 50% at 25% 30%, rgba(76,175,80,.7), transparent 70%), radial-gradient(70% 60% at 80% 85%, #1b5e20, transparent 70%), radial-gradient(50% 45% at 72% 22%, rgba(165,214,167,.4), transparent 70%), linear-gradient(170deg, #0b2e1a, #133d22 50%, #081c10)'
    },
    {
      id: 'nebula', name: 'Nebula', color: '#b44be1', dark: true,
      background: `${stars}, radial-gradient(45% 40% at 30% 35%, #ff4ecd, transparent 70%), radial-gradient(50% 45% at 70% 62%, #4361ee, transparent 70%), radial-gradient(35% 35% at 56% 20%, rgba(247,37,133,.65), transparent 70%), radial-gradient(100% 80% at 50% 50%, #1a0b3d, #05030f)`
    },
    {
      id: 'midnight', name: 'Midnight', color: '#4a5aa8', dark: true,
      background: `${stars}, radial-gradient(50% 40% at 75% 18%, #3a4a8a, transparent 70%), radial-gradient(60% 50% at 20% 88%, #1f2a5a, transparent 70%), linear-gradient(180deg, #05070f, #0d1330)`
    },
    {
      id: 'ember', name: 'Ember', color: '#ff5a1f', dark: true,
      background: 'radial-gradient(65% 50% at 50% 112%, #ff6a00, transparent 70%), radial-gradient(50% 40% at 15% 85%, #ee0979, transparent 70%), radial-gradient(40% 35% at 85% 80%, rgba(255,140,0,.55), transparent 70%), linear-gradient(180deg, #120404, #2d0a0a 60%, #4a1206)'
    },
    {
      id: 'sakura', name: 'Sakura', color: '#f06292', dark: false,
      background: 'radial-gradient(55% 50% at 20% 25%, #ffd1dc, transparent 70%), radial-gradient(60% 55% at 85% 72%, #ffadc2, transparent 70%), radial-gradient(45% 45% at 62% 18%, #fff0f5, transparent 70%), linear-gradient(160deg, #fde4ec, #f8c8d8)'
    },
    {
      id: 'desert', name: 'Desert', color: '#d4774a', dark: false,
      background: 'radial-gradient(70% 50% at 50% 105%, #c1663c, transparent 70%), radial-gradient(60% 50% at 20% 30%, #f6d6a8, transparent 70%), radial-gradient(50% 50% at 85% 25%, #e9a46a, transparent 70%), linear-gradient(180deg, #f3c58f, #d98c5f)'
    },
    {
      id: 'lavender', name: 'Lavender', color: '#8e7cf0', dark: false,
      background: 'radial-gradient(60% 55% at 22% 25%, #e0c3fc, transparent 70%), radial-gradient(60% 55% at 80% 78%, #8ec5fc, transparent 70%), radial-gradient(40% 40% at 70% 22%, rgba(255,255,255,.6), transparent 70%), linear-gradient(135deg, #c9b6f2, #a5b8f3)'
    },
    {
      id: 'glacier', name: 'Glacier', color: '#4a90d9', dark: false,
      background: 'radial-gradient(60% 55% at 20% 20%, #ffffff, transparent 70%), radial-gradient(60% 55% at 80% 82%, #a1c4fd, transparent 70%), radial-gradient(45% 45% at 76% 24%, #c2e9fb, transparent 70%), linear-gradient(160deg, #e6f0fa, #b8d4f0)'
    },
    {
      id: 'citrus', name: 'Citrus', color: '#6aa84f', dark: false,
      background: 'radial-gradient(60% 55% at 25% 30%, #f9f871, transparent 70%), radial-gradient(60% 55% at 82% 78%, #6fcf57, transparent 70%), radial-gradient(40% 40% at 75% 20%, rgba(255,255,255,.55), transparent 70%), linear-gradient(140deg, #d4fc79, #96e6a1)'
    }
  ];

  const ALIGNMENT_WORDS = new Set(['top', 'bottom', 'left', 'right', 'center']);
  const REPEATS = new Set(['no-repeat', 'repeat', 'repeat-x', 'repeat-y']);

  function colorHex(color) {
    if (COLOR_PRESETS[color]) return COLOR_PRESETS[color];
    return /^#[0-9a-f]{6}$/i.test(String(color)) ? String(color).toLowerCase() : COLOR_PRESETS.graphite;
  }

  function hexToRGB(hex) {
    const value = parseInt(colorHex(hex).slice(1), 16);
    return [value >> 16 & 255, value >> 8 & 255, value & 255];
  }

  function luminance(hex) {
    const [r, g, b] = hexToRGB(hex).map((channel) => {
      const value = channel / 255;
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function isDarkColor(hex) {
    return luminance(hex) < 0.32;
  }

  /** The New Tab background as a CSS `background` value, plus whether text should be light. */
  function newTabBackground(theme) {
    if (theme?.webStore) {
      const ws = theme.webStore;
      const layers = [];
      if (ws.ntpImage) {
        const repeat = REPEATS.has(ws.ntpRepeat) ? ws.ntpRepeat : 'no-repeat';
        const position = String(ws.ntpAlignment || 'center').split(/\s+/).filter((word) => ALIGNMENT_WORDS.has(word)).join(' ') || 'center';
        layers.push(`url("${ws.ntpImage}") ${position} / ${repeat === 'no-repeat' ? 'cover' : 'auto'} ${repeat}`);
      }
      if (ws.ntpColor) layers.push(ws.ntpColor);
      return layers.length ? { css: layers.join(', '), dark: ws.ntpDark } : null;
    }
    const background = theme?.background;
    if (!background) return null;
    if (background.kind === 'gallery') {
      const item = GALLERY.find((entry) => entry.id === background.id);
      return item ? { css: item.background, dark: item.dark } : null;
    }
    if (background.kind === 'image' && background.image) {
      return { css: `url("${background.image}") center / cover no-repeat`, dark: background.dark };
    }
    return null;
  }

  /**
   * The scene behind the glass letter: the New Tab background when the profile has one,
   * otherwise a gradient mixed from its frame color.
   */
  function logoScene(theme) {
    if (theme && !theme.unavailable) {
      const background = newTabBackground(theme);
      if (background?.css) return background.css;
      const hex = colorHex(theme.color || 'blue');
      const deep = `#${hexToRGB(hex).map((channel) => Math.round(channel * 0.28).toString(16).padStart(2, '0')).join('')}`;
      return `radial-gradient(75% 65% at 24% 12%, rgba(255,255,255,.62), transparent 58%), radial-gradient(80% 70% at 88% 100%, ${hex}, transparent 68%), linear-gradient(155deg, ${hex}, ${deep})`;
    }
    return null;
  }

  /** Applies a profile theme's colors to a trusted Artemis document. */
  function applyColor(rootElement, theme) {
    const color = theme?.color || 'graphite';
    rootElement.style.removeProperty('--pane-color-rgb');
    if (COLOR_PRESETS[color]) rootElement.dataset.paneColor = color;
    else {
      rootElement.dataset.paneColor = 'custom';
      rootElement.style.setProperty('--pane-color-rgb', hexToRGB(color).join(', '));
    }
  }

  // Six faces that ship with every supported macOS, so websites can use them without downloads.
  // "system" is the default: Artemis keeps the macOS font and websites keep their own.
  const FONTS = [
    { id: 'system', name: 'System', detail: 'San Francisco. Websites keep their own fonts.', stack: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", sans-serif' },
    { id: 'helvetica', name: 'Helvetica Neue', detail: 'A neutral, classic sans serif.', stack: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
    { id: 'avenir', name: 'Avenir Next', detail: 'A rounder, geometric sans serif.', stack: '"Avenir Next", Avenir, "Helvetica Neue", sans-serif' },
    { id: 'georgia', name: 'Georgia', detail: 'A sturdy serif made for screens.', stack: 'Georgia, "Times New Roman", serif' },
    { id: 'charter', name: 'Charter', detail: 'A calm book serif for long reads.', stack: 'Charter, "Iowan Old Style", Georgia, serif' },
    { id: 'menlo', name: 'Menlo', detail: 'Monospaced, every letter the same width.', stack: 'Menlo, Monaco, "Courier New", monospace' }
  ];
  const DEFAULT_FONT = 'system';

  function fontById(id) {
    return FONTS.find((font) => font.id === id) || FONTS[0];
  }

  /** Sets the interface font of a trusted Artemis document; the system font clears the override. */
  function applyFont(rootElement, id) {
    const font = fontById(id);
    if (font.id === DEFAULT_FONT) rootElement.style.removeProperty('--font-ui');
    else rootElement.style.setProperty('--font-ui', font.stack);
    rootElement.dataset.font = font.id;
  }

  const api = { COLOR_PRESETS, GALLERY, FONTS, DEFAULT_FONT, fontById, applyFont, colorHex, hexToRGB, luminance, isDarkColor, newTabBackground, logoScene, applyColor };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ArtemisThemes = api;
})(typeof self !== 'undefined' ? self : this);
