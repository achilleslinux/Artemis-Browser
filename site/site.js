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
