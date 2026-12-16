const https = require('node:https');

const UA = 'ArtemisBrowser/0.9.0 (https://github.com/achilleslinux/Artemis-Browser; daily-wallpaper)';
const HOSTS = new Set(['commons.wikimedia.org', 'upload.wikimedia.org', 'thumb.wikimedia.org']);

function allowed(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

function request(url, { binary = false, redirects = 0 } = {}) {
  if (!allowed(url)) return Promise.reject(new Error('Unexpected wallpaper address.'));
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': UA, Accept: binary ? 'image/*' : 'application/json' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (redirects > 4) return reject(new Error('Too many redirects.'));
        const next = new URL(res.headers.location, url).toString();
        return resolve(request(next, { binary, redirects: redirects + 1 }));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`Wallpaper request failed (${res.statusCode}).`));
      }
      const chunks = [];
      let size = 0;
      const limit = binary ? 6000000 : 1000000;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > limit) {
          req.destroy();
          reject(new Error('Wallpaper response was too large.'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.setTimeout(12000, () => req.destroy(new Error('Wallpaper request timed out.')));
    req.on('error', reject);
  });
}

function plain(value) {
  return String(value || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_match, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

/** Wikimedia Commons Picture of the Day. The pictures are freely licensed and the API needs no key. */
async function pictureOfTheDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('Invalid day.');
  const templateURL = `https://commons.wikimedia.org/w/api.php?action=parse&format=json&prop=wikitext&page=${encodeURIComponent(`Template:Potd/${day}`)}`;
  const template = JSON.parse(await request(templateURL));
  const wikitext = template?.parse?.wikitext?.['*'] || '';
  const filename = (wikitext.match(/Potd filename\|1=\s*([^|<]+)/) || [])[1]?.trim();
  if (!filename || /[\\/]/.test(filename)) throw new Error('Picture of the day had no file.');
  const infoURL = `https://commons.wikimedia.org/w/api.php?${new URLSearchParams({
    action: 'query',
    format: 'json',
    titles: `File:${filename}`,
    prop: 'imageinfo',
    iiprop: 'url|mime|extmetadata',
    iiurlwidth: '1600'
  })}`;
  const info = JSON.parse(await request(infoURL));
  const page = Object.values(info?.query?.pages || {})[0];
  const image = page?.imageinfo?.[0];
  const source = image?.thumburl || image?.url;
  if (!image || image.mime !== 'image/jpeg' || !allowed(source)) throw new Error('Picture of the day was not a JPEG.');
  const meta = image.extmetadata || {};
  return {
    buffer: await request(source, { binary: true }),
    title: (plain(meta.ImageDescription?.value) || filename.replace(/\.[^.]+$/, '')).replace(/\s*Note:.*/i, ''),
    credit: plain(meta.Artist?.value),
    license: plain(meta.LicenseShortName?.value),
    page: typeof image.descriptionurl === 'string' && image.descriptionurl.startsWith('https://commons.wikimedia.org/')
      ? image.descriptionurl
      : `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(filename)}`
  };
}

module.exports = { pictureOfTheDay, plain };
