/* Hosted GCSE Chemistry lessons for /papers Videos and public /resources pages. */

export const RESOURCES_PUBLIC_BASE =
  "https://xugsznxfvpbifpzpuoek.supabase.co/storage/v1/object/public/resources";

function calculationLesson({ title, topicSlug, file_name, source_path, description }) {
  return {
    level: "GCSE/IGCSE",
    subject: "Chemistry",
    exam_board: "Edexcel",
    resource_category: "Videos",
    all_boards: true,
    title,
    topicSlug,
    file_name,
    source_path,
    description,
    hosted: false,
    poster_url: `/resources/gcse/chemistry/videos/${topicSlug}/poster.jpg`,
    file_url_override: `/resources/gcse/chemistry/videos/${topicSlug}/${file_name}`,
    notesHtml: `<div class="callout">Original JD Science GCSE Chemistry lesson. Watch on this page, or download the MP4.</div><p>${description}</p>`,
  };
}

function foundationLesson({ title, topicSlug, file_name, description }) {
  const storageFolder = `gcse-igcse/chemistry/videos/${topicSlug}`;
  return {
    level: "GCSE/IGCSE",
    subject: "Chemistry",
    exam_board: "Edexcel",
    resource_category: "Videos",
    all_boards: true,
    title,
    topicSlug,
    file_name,
    source_path: null,
    hosted: true,
    description,
    file_url_override: `${RESOURCES_PUBLIC_BASE}/${storageFolder}/${file_name}`,
    caption_url: `/resources/gcse/chemistry/videos/${topicSlug}/captions.vtt`,
    poster_url: `/resources/gcse/chemistry/videos/${topicSlug}/poster.jpg`,
    notesHtml: `<div class="callout">Original JD Science GCSE Chemistry lesson. Captions are available in the player.</div><p>${description}</p>`,
  };
}

function publicLesson({ title, topicSlug, file_name, description }) {
  return {
    level: "GCSE/IGCSE",
    subject: "Chemistry",
    exam_board: "Edexcel",
    resource_category: "Videos",
    all_boards: true,
    title,
    topicSlug,
    file_name,
    source_path: null,
    hosted: false,
    description,
    file_url_override: `/resources/gcse/chemistry/videos/${topicSlug}/${file_name}`,
    caption_url: `/resources/gcse/chemistry/videos/${topicSlug}/captions.vtt`,
    poster_url: `/resources/gcse/chemistry/videos/${topicSlug}/poster.jpg`,
    notesHtml: `<div class="callout">Original JD Science GCSE Chemistry lesson. Captions are available in the player.</div><p>${description}</p>`,
  };
}

function chemicalChangesLesson({ title, topicSlug, file_name, description }) {
  const storageFolder = `gcse-igcse/chemistry/videos/${topicSlug}`;
  return {
    level: "GCSE/IGCSE",
    subject: "Chemistry",
    exam_board: "Edexcel",
    resource_category: "Videos",
    all_boards: true,
    title,
    topicSlug,
    file_name,
    source_path: null,
    hosted: true,
    description,
    file_url_override: `${RESOURCES_PUBLIC_BASE}/${storageFolder}/${file_name}`,
    caption_url: `/resources/gcse/chemistry/videos/${topicSlug}/captions.vtt`,
    poster_url: `/resources/gcse/chemistry/videos/${topicSlug}/poster.jpg`,
    notesHtml: `<div class="callout">Original JD Science GCSE Chemistry lesson. Captions are available in the player.</div><p>${description}</p>`,
  };
}

export const GCSE_CHEMISTRY_KEY_CONCEPTS_VIDEO = {
  level: "GCSE/IGCSE",
  subject: "Chemistry",
  exam_board: "Edexcel",
  resource_category: "Videos",
  title: "Topic 1 Key Concepts In Chemistry",
  embed_url: "https://share.synthesia.io/embeds/videos/99d5e9d6-8756-4051-9e53-246cc6af911e",
  all_boards: true,
};

export const GCSE_CHEMISTRY_ATOMS_BONDING_VIDEOS = [
  publicLesson({
    title: "The Atom",
    topicSlug: "the-atom",
    file_name: "jdscience-the-atom-1080p.mp4",
    description: "Protons, neutrons and electrons, nuclear symbols, isotopes, electron shells and how an atom forms a positive ion, with 2D diagrams.",
  }),
  publicLesson({
    title: "Atomic Theory",
    topicSlug: "atomic-theory",
    file_name: "jdscience-atomic-theory-1080p.mp4",
    description: "How experiments changed the atomic model, from Dalton’s spheres to Rutherford’s nucleus, Bohr’s shells and Chadwick’s neutron.",
  }),
  publicLesson({
    title: "Elements and Isotopes",
    topicSlug: "elements-and-isotopes",
    file_name: "jdscience-elements-and-isotopes-1080p.mp4",
    description: "Identify elements from proton number, compare isotopes, and calculate relative atomic mass from percentage abundance.",
  }),
  publicLesson({
    title: "The Periodic Table",
    topicSlug: "the-periodic-table",
    file_name: "jdscience-the-periodic-table-1080p.mp4",
    description: "How the periodic table is organised, including Mendeleev, groups, periods, outer electrons and trends in reactivity.",
  }),
  publicLesson({
    title: "Ions and Ionic Bonding",
    topicSlug: "ions-and-ionic-bonding",
    file_name: "jdscience-ions-and-ionic-bonding-1080p.mp4",
    description: "How atoms form ions by transferring electrons, then how opposite charges make ionic compounds such as NaCl and MgCl2.",
  }),
  publicLesson({
    title: "Covalent Bonds",
    topicSlug: "covalent-bonds",
    file_name: "jdscience-covalent-bonds-1080p.mp4",
    description: "Covalent bonds as shared pairs of electrons, including dot-and-cross diagrams for chlorine and ammonia.",
  }),
  publicLesson({
    title: "Covalent Structures",
    topicSlug: "covalent-structures",
    file_name: "jdscience-covalent-structures-1080p.mp4",
    description: "Why simple molecules melt easily, why giant covalent structures do not, and why graphite conducts when diamond does not.",
  }),
  publicLesson({
    title: "Metallic Bonding",
    topicSlug: "metallic-bonding",
    file_name: "jdscience-metallic-bonding-1080p.mp4",
    description: "Metallic bonding, why metals conduct and bend, and how alloying makes metals such as steel harder.",
  }),
];

export const GCSE_CHEMISTRY_FOUNDATION_VIDEOS = [
  foundationLesson({
    title: "States of Matter",
    topicSlug: "states-of-matter",
    file_name: "jdscience-states-of-matter-1080p.mp4",
    description: "Particle arrangement and movement in solids, liquids and gases, with exam-style questions.",
  }),
  foundationLesson({
    title: "Changes of State",
    topicSlug: "changes-of-state",
    file_name: "jdscience-changes-of-state-1080p.mp4",
    description: "Melting, boiling, evaporation and condensation, including an accurate heating curve.",
  }),
  foundationLesson({
    title: "Pure Substances and Mixtures",
    topicSlug: "pure-substances-and-mixtures",
    file_name: "jdscience-pure-substances-and-mixtures-1080p.mp4",
    description: "How melting points show purity, and how mixtures differ from pure substances.",
  }),
  foundationLesson({
    title: "Separation Techniques",
    topicSlug: "separation-techniques",
    file_name: "jdscience-separation-techniques-1080p.mp4",
    description: "Filtration, crystallisation, simple distillation and fractional distillation.",
  }),
  foundationLesson({
    title: "Chromatography",
    topicSlug: "chromatography",
    file_name: "jdscience-chromatography-1080p.mp4",
    description: "Paper chromatography, Rf values and why different dyes separate.",
  }),
  foundationLesson({
    title: "Potable Water and Waste Water Treatment",
    topicSlug: "potable-water",
    file_name: "jdscience-potable-water-1080p.mp4",
    description: "Potable water, sewage treatment and why desalination can be expensive.",
  }),
];

export const GCSE_CHEMISTRY_CALCULATION_VIDEOS = [
  calculationLesson({
    title: "Calculating Moles",
    topicSlug: "calculating-moles",
    file_name: "jdscience-moles-1080p.mp4",
    source_path: "content/videos/moles/jdscience-moles-1080p.mp4",
    description: "How to calculate moles from mass and relative formula mass, with worked examples and a practice question.",
  }),
  calculationLesson({
    title: "Concentration",
    topicSlug: "concentration",
    file_name: "jdscience-concentration-1080p.mp4",
    source_path: "content/videos/concentration/jdscience-concentration-1080p.mp4",
    description: "Concentration in mol/dm³ from moles and volume, with unit conversions and a practice question.",
  }),
  calculationLesson({
    title: "Percentage by Mass",
    topicSlug: "percentage-by-mass",
    file_name: "jdscience-percentage-by-mass-1080p.mp4",
    source_path: "content/videos/percentage-by-mass/jdscience-percentage-by-mass-1080p.mp4",
    description: "Percentage by mass from an element's Ar and the compound's Mr, with worked examples and a practice question.",
  }),
  calculationLesson({
    title: "Empirical Formulae",
    topicSlug: "empirical-formulae",
    file_name: "jdscience-empirical-formulae-1080p.mp4",
    source_path: "content/videos/empirical-formula/jdscience-empirical-formulae-1080p.mp4",
    description: "Finding an empirical formula from percentage composition, including dividing by Ar and simplifying the ratio.",
  }),
  calculationLesson({
    title: "Atom Economy",
    topicSlug: "atom-economy",
    file_name: "jdscience-atom-economy-1080p.mp4",
    source_path: "content/videos/atom-economy/jdscience-atom-economy-1080p.mp4",
    description: "Atom economy from the Mr of the desired product and the total Mr of all products, with a practice question.",
  }),
];

export const GCSE_CHEMISTRY_CHEMICAL_CHANGES_VIDEOS = [
  chemicalChangesLesson({
    title: "Acids, Bases and Alkalis",
    topicSlug: "acids-bases-alkalis",
    file_name: "jdscience-acids-bases-alkalis-1080p.mp4",
    description: "Acids, bases and alkalis, including hydrogen ions, hydroxide ions and why not every base is an alkali.",
  }),
  chemicalChangesLesson({
    title: "Indicators and the pH Scale",
    topicSlug: "indicators-and-ph",
    file_name: "jdscience-indicators-and-ph-1080p.mp4",
    description: "Litmus, universal indicator and the pH scale, including how pH links to hydrogen ion concentration.",
  }),
  chemicalChangesLesson({
    title: "Strong and Weak Acids",
    topicSlug: "strong-and-weak-acids",
    file_name: "jdscience-strong-and-weak-acids-1080p.mp4",
    description: "Higher Tier: strong and weak acids, ionisation, and why strength is not the same as concentration.",
  }),
  chemicalChangesLesson({
    title: "Acids Reacting with Metals",
    topicSlug: "acids-metals-redox",
    file_name: "jdscience-acids-metals-redox-1080p.mp4",
    description: "Metal-acid reactions, the hydrogen test, reactivity, and Higher Tier redox half-equations.",
  }),
  chemicalChangesLesson({
    title: "Neutralisation and Gas Tests",
    topicSlug: "neutralisation-and-gas-tests",
    file_name: "jdscience-neutralisation-and-gas-tests-1080p.mp4",
    description: "Neutralisation reactions, carbonate and oxide reactions, and the hydrogen, oxygen and carbon dioxide tests.",
  }),
  chemicalChangesLesson({
    title: "Making Soluble and Insoluble Salts",
    topicSlug: "soluble-and-insoluble-salts",
    file_name: "jdscience-soluble-and-insoluble-salts-1080p.mp4",
    description: "How to make soluble salts by crystallisation and insoluble salts by precipitation, with solubility rules.",
  }),
  chemicalChangesLesson({
    title: "Acid-Alkali Titration",
    topicSlug: "acid-alkali-titration",
    file_name: "jdscience-acid-alkali-titration-1080p.mp4",
    description: "Titration apparatus and method, concordant titres, and calculating unknown concentration.",
  }),
  chemicalChangesLesson({
    title: "Electrolysis: Ions and Electrodes",
    topicSlug: "electrolysis-ions-electrodes",
    file_name: "jdscience-electrolysis-ions-electrodes-1080p.mp4",
    description: "What an electrolyte is, how ions move, and what happens at the anode and cathode.",
  }),
  chemicalChangesLesson({
    title: "Electrolysis of Molten Ionic Compounds",
    topicSlug: "electrolysis-molten-ionic",
    file_name: "jdscience-electrolysis-molten-ionic-1080p.mp4",
    description: "Electrolysis of molten ionic compounds, including lead bromide and aluminium extraction ideas.",
  }),
  chemicalChangesLesson({
    title: "Electrolysis of Aqueous Solutions",
    topicSlug: "electrolysis-aqueous-solutions",
    file_name: "jdscience-electrolysis-aqueous-solutions-1080p.mp4",
    description: "Rules for aqueous electrolysis, including hydrogen versus metal at the cathode and halide versus oxygen at the anode.",
  }),
  chemicalChangesLesson({
    title: "Copper Purification by Electrolysis",
    topicSlug: "copper-purification",
    file_name: "jdscience-copper-purification-1080p.mp4",
    description: "Purifying copper by electrolysis, including electrode reactions, sludge and why the electrolyte stays blue.",
  }),
  chemicalChangesLesson({
    title: "Chemical Changes: Exam Practice",
    topicSlug: "chemical-changes-exam-practice",
    file_name: "jdscience-chemical-changes-exam-practice-1080p.mp4",
    description: "Synoptic GCSE practice covering acids, salt-making, titration ideas and electrolysis rules.",
  }),
];

export const GCSE_CHEMISTRY_LESSON_VIDEOS = [
  ...GCSE_CHEMISTRY_ATOMS_BONDING_VIDEOS,
  ...GCSE_CHEMISTRY_FOUNDATION_VIDEOS,
  ...GCSE_CHEMISTRY_CHEMICAL_CHANGES_VIDEOS,
  ...GCSE_CHEMISTRY_CALCULATION_VIDEOS,
];

export const GCSE_CHEMISTRY_CHEMICAL_CHANGES_AWAITING_NARRATION = false;

export const GCSE_CHEMISTRY_VIDEOS = [
  ...GCSE_CHEMISTRY_LESSON_VIDEOS,
  GCSE_CHEMISTRY_KEY_CONCEPTS_VIDEO,
];
