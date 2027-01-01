import fs from "node:fs";
import path from "node:path";

const STYLES = '<link rel="stylesheet" href="/jdscience-brand.css" />';
const IMAGE = '<img class="jds-brand-image" src="/jdscience-logo.webp" width="360" height="302" alt="JD Science Education" decoding="async" />';
const BRAND = `<a href="/" class="jds-brand" aria-label="JD Science home">${IMAGE}<span class="jds-brand-text">jdscience.co.uk</span></a>`;
const HEADER = `<div class="jds-static-header"><div class="jds-static-inner">${BRAND}</div></div>`;
const WORKSHEET = `<div class="jds-worksheet-logo"><a href="/" class="jds-brand" aria-label="JD Science home">${IMAGE}</a></div>`;

// Existing SEO and worksheet files are generated and checked in. Apply the
// current brand at build time so every page uses it without rewriting content,
// changing canonical URLs, or modifying hundreds of published source documents.
export function brandStaticHtml(html) {
  if (html.includes('class="jds-brand"')) return html;
  const decorated = html.includes('<div class="brand">') && html.includes('<div class="logo">')
    ? html.replace('<div class="logo">', WORKSHEET + '<div class="logo">')
    : html.replace(/<body(?:\s[^>]*)?>/i, match => match + '\n  ' + HEADER);
  if (decorated === html) return html;
  return decorated.includes(STYLES) ? decorated : decorated.replace('</head>', '  ' + STYLES + '\n</head>');
}

const WEBSITE_SECTIONS = ["about", "terms", "tutors", "resources", "worksheets"];
function visit(directory) {
  if (!fs.existsSync(directory)) return 0;
  let branded = 0;
  for (const entry of fs.readdirSync(directory, {withFileTypes:true})) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) branded += visit(file);
    else if (entry.isFile() && entry.name.endsWith(".html")) {
      const original = fs.readFileSync(file,"utf8");
      const enhanced = brandStaticHtml(original);
      if (enhanced !== original) {
        fs.writeFileSync(file, enhanced);
        branded++;
      }
    }
  }
  return branded;
}

export function brandStaticPages(outputDir) {
  return WEBSITE_SECTIONS.reduce((total, section) => total + visit(path.join(outputDir,section)),0);
}

export function staticBrandPlugin() {
  let outputDir;
  return {
    name: "jdscience-static-page-brand",
    apply: "build",
    configResolved(config) { outputDir = path.resolve(config.root,config.build.outDir); },
    closeBundle() {
      console.log(`JD Science brand applied to ${brandStaticPages(outputDir)} static website pages.`);
    },
  };
}
