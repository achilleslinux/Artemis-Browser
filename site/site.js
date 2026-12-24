const repo = "achilleslinux/Artemis-Browser";
const releases = `https://github.com/${repo}/releases/latest`;

async function pointAtLatestDmg() {
  const links = document.querySelectorAll("[data-download]");
  try {
    const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { Accept: "application/vnd.github+json" }
    });
    if (!response.ok) throw new Error(String(response.status));
    const release = await response.json();
    const dmg = (release.assets || []).find((asset) => asset.name?.endsWith("-arm64.dmg"));
    if (!dmg?.browser_download_url) throw new Error("missing dmg");
    const version = String(release.tag_name || "").replace(/^v/i, "");
    links.forEach((link) => {
      link.href = dmg.browser_download_url;
      const label = link.querySelector("[data-download-label]");
      if (label && version) label.textContent = `Download ${version}`;
    });
    const note = document.querySelector("[data-download-note]");
    if (note && version) note.textContent = `Apple silicon DMG · version ${version}`;
  } catch {
    links.forEach((link) => { link.href = releases; });
  }
}

pointAtLatestDmg();

async function showDownloadCount() {
  const note = document.querySelector("[data-download-count]");
  if (!note) return;
  try {
    const response = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=100`, {
      headers: { Accept: "application/vnd.github+json" }
    });
    if (!response.ok) throw new Error(String(response.status));
    const releases = await response.json();
    const total = releases.reduce((sum, release) => {
      return sum + (release.assets || []).reduce((count, asset) => count + (Number(asset.download_count) || 0), 0);
    }, 0);
    note.hidden = false;
    note.textContent = total === 1 ? "1 download" : `${total.toLocaleString()} downloads`;
  } catch {
    note.hidden = true;
  }
}

showDownloadCount();

const motion = window.matchMedia("(prefers-reduced-motion: reduce)");

function armReveals() {
  const nodes = document.querySelectorAll(".reveal");
  if (motion.matches || !("IntersectionObserver" in window)) {
    nodes.forEach((node) => node.classList.add("in"));
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("in");
      observer.unobserve(entry.target);
    });
  }, { threshold: 0.18 });
  nodes.forEach((node) => observer.observe(node));
}

function followPointer() {
  if (motion.matches || !window.matchMedia("(pointer: fine)").matches) return;
  window.addEventListener("pointermove", (event) => {
    document.documentElement.style.setProperty("--mx", `${event.clientX}px`);
    document.documentElement.style.setProperty("--my", `${event.clientY}px`);
  }, { passive: true });
  document.querySelectorAll(".card").forEach((card) => {
    card.addEventListener("pointermove", (event) => {
      const box = card.getBoundingClientRect();
      card.style.setProperty("--cx", `${event.clientX - box.left}px`);
      card.style.setProperty("--cy", `${event.clientY - box.top}px`);
    });
  });
}

const scenes = [
  {
    query: "wiki",
    rows: [
      ["Wikipedia", "wikipedia.org"],
      ["Wikipedia, the free encyclopedia", "en.wikipedia.org"],
      ["wiki", "Google"]
    ]
  },
  {
    query: "maps",
    rows: [
      ["Maps", "maps.google.com"],
      ["maps", "Google"]
    ]
  },
  {
    query: "github.com",
    rows: [
      ["GitHub", "github.com"],
      ["github", "Google"]
    ]
  }
];

function playOmnibox() {
  const typed = document.querySelector("[data-typed]");
  const list = document.querySelector("[data-suggest]");
  if (!typed || !list || motion.matches) return;
  let scene = 0;
  let timer = 0;

  const paint = (text, rows) => {
    typed.textContent = text;
    list.hidden = rows.length === 0;
    list.replaceChildren(...rows.map(([title, detail], index) => {
      const item = document.createElement("li");
      if (index === 0) item.className = "on";
      const strong = document.createElement("strong");
      strong.textContent = title;
      const em = document.createElement("em");
      em.textContent = detail;
      item.append(strong, em);
      return item;
    }));
  };

  const step = () => {
    const current = scenes[scene % scenes.length];
    scene += 1;
    let count = 0;
    window.clearInterval(timer);
    timer = window.setInterval(() => {
      count += 1;
      paint(current.query.slice(0, count), count >= current.query.length ? current.rows : []);
      if (count >= current.query.length) window.clearInterval(timer);
    }, 90);
  };

  step();
  window.setInterval(step, 7200);
}

armReveals();
followPointer();
playOmnibox();
