"""Original JD Science Topic 1 lessons. Same science and order as the reference topic, original wording. 2D pictures only."""

from __future__ import annotations

from gcse_atoms_bonding import pictures as pic
from gcse_atoms_bonding.sample_style import content_slide, outro_card, title_card

OPEN = "Hello and welcome back to JD Science."
CLOSE = (
    "If this explanation has helped, please subscribe to JD Science and visit "
    "j d science dot co dot u k for further explanations and revision resources. "
    "Thank you for watching, and I look forward to seeing you in the next lesson."
)


def _spec(slug, title, number, topic, parts, slides):
    spoken = "\n\n".join([OPEN, *parts, CLOSE])
    content = []
    page = 1
    built = [{"id": "intro", "cue": "Hello and welcome back to JD Science", "kind": "title"}]
    for slide in slides:
        built.append({**slide, "kind": "content", "page": page})
        page += 1
    built.append({"id": "outro", "cue": "please subscribe to JD Science", "kind": "outro"})
    return {
        "slug": slug,
        "title": title,
        "number": number,
        "topic": topic,
        "filename": f"jdscience-{slug}-1080p.mp4",
        "spoken": spoken,
        "slides": built,
        "total": page - 1,
        "reveals": [],
        "animate": set(),
    }


def render_slide(spec: dict, slide: dict):
    if slide["kind"] == "title":
        return title_card(spec["number"], "ATOMS & BONDING", spec["title"])
    if slide["kind"] == "outro":
        return outro_card()
    return content_slide(
        spec["number"],
        spec["topic"],
        slide["page"],
        spec["total"],
        slide["heading"],
        slide["body"],
        slide["diagram"],
    )


THE_ATOM = _spec(
    "the-atom", "The Atom", "01", "THE ATOM",
    [
        "In this lesson we look at the structure of the atom, nuclear symbols, isotopes, electron energy levels, and how an atom can form a positive ion.",
        "Every atom has a nucleus at the centre. The nucleus contains protons and neutrons. Electrons occupy shells around the nucleus.",
        "A proton has a relative charge of plus one and a relative mass of one. A neutron has no charge and a relative mass of one. An electron has a relative charge of minus one, and it is about two thousand times smaller than a proton or a neutron, so we treat its relative mass as nearly zero.",
        "The nuclear symbol shows the element. The atomic number sits at the bottom left. It is the number of protons, and that number decides which element the atom is. Lithium has three protons. An atom with four protons would not be lithium.",
        "The mass number sits at the top left. It is the total number of protons and neutrons. For lithium-seven that total is seven, so there are four neutrons.",
        "A normal atom is electrically neutral, so the number of electrons equals the number of protons. Lithium therefore has three electrons.",
        "Isotopes are atoms with the same number of protons but different numbers of neutrons, so they have the same atomic number and different mass numbers. Lithium-seven has four neutrons. Lithium-six has three neutrons.",
        "Usually only one or two isotopes of an element are stable. Unstable isotopes can change into other elements. They may give out neutrons, or they may give out alpha, beta or gamma radiation.",
        "Electrons sit in energy levels, which we also call shells. Shells further from the nucleus have more energy.",
        "If an electron takes in enough energy, for example from electromagnetic radiation, it can jump to a higher shell. We say the electron is excited. Soon afterwards it falls back down and gives that energy out again as electromagnetic radiation.",
        "If an outer electron takes in even more energy, it can leave the atom completely. The particle then has more protons than electrons, so it is a positive ion. Radiation that can knock electrons off atoms is called ionising radiation.",
    ],
    [
        {"id": "aims", "cue": "structure of the atom, nuclear symbols", "heading": "Lesson aims", "body": "Particles, symbols, isotopes, shells and positive ions.", "diagram": lambda im, b: pic.bullets(im, b, ["Name the three particles", "Read a nuclear symbol", "Explain isotopes", "Describe ionisation"])},
        {"id": "structure", "cue": "Every atom has a nucleus at the centre", "heading": "The atom", "body": "A nucleus of protons and neutrons, with electrons in shells.", "diagram": pic.atom},
        {"id": "particles", "cue": "A proton has a relative charge of plus one", "heading": "Subatomic particles", "body": "The electron is about two thousand times lighter than a proton.", "diagram": pic.particle_table},
        {"id": "symbol", "cue": "The nuclear symbol shows the element", "heading": "Nuclear symbol", "body": "Atomic number bottom left. Mass number top left.", "diagram": lambda im, b: pic.nuclear_symbol(im, b)},
        {"id": "mass", "cue": "The mass number sits at the top left", "heading": "Mass number", "body": "Mass number is protons plus neutrons. Lithium-7 has four neutrons.", "diagram": lambda im, b: pic.nuclear_symbol(im, b, caption="Lithium-7")},
        {"id": "neutral", "cue": "A normal atom is electrically neutral", "heading": "Neutral atoms", "body": "Electrons equal protons, so the charges cancel.", "diagram": lambda im, b: pic.atom(im, b, 3, "Three electrons for lithium")},
        {"id": "isotopes", "cue": "Isotopes are atoms with the same number of protons", "heading": "Isotopes", "body": "Same protons, different neutrons. Lithium-6 and lithium-7.", "diagram": lambda im, b: pic.three_symbols(im, b, [("6", "3", "Li", "3 n"), ("7", "3", "Li", "4 n"), ("8", "3", "Li", "5 n")])},
        {"id": "decay", "cue": "Unstable isotopes can change into other elements", "heading": "Unstable isotopes", "body": "They may emit neutrons, or alpha, beta or gamma radiation.", "diagram": lambda im, b: pic.bullets(im, b, ["Only some isotopes are stable", "Unstable isotopes can decay", "Radiation: alpha, beta, gamma"])},
        {"id": "shells", "cue": "Electrons sit in energy levels", "heading": "Energy levels", "body": "Shells further out have more energy.", "diagram": lambda im, b: pic.atom(im, b, 3, "Energy levels around the nucleus")},
        {"id": "excited", "cue": "If an electron takes in enough energy", "heading": "Excited electrons", "body": "An electron can jump up, then fall back and emit radiation.", "diagram": lambda im, b: pic.atom(im, b, 3, "Jump up, then fall back")},
        {"id": "ionise", "cue": "If an outer electron takes in even more energy", "heading": "Ionisation", "body": "The electron leaves. More protons than electrons: a positive ion.", "diagram": lambda im, b: pic.formula_card(im, b, ["atom  →  positive ion", "outer electron leaves", "ionising radiation knocks electrons off"])},
    ],
)

ATOMIC_THEORY = _spec(
    "atomic-theory", "Atomic Theory", "02", "ATOMIC THEORY",
    [
        "In this lesson we follow how experiments changed our picture of the atom, from an indivisible particle to the nuclear model we use today.",
        "Around four hundred B C, Democritus suggested that matter is made of tiny particles that cannot be cut any further, with empty space between them. The idea came from reasoning. It would take a long time before anyone could test it.",
        "In the early eighteen hundreds, John Dalton described atoms as solid spheres. Each element had its own type of atom. Combining those spheres in fixed ratios helped explain why a compound always has the same proportions of its elements.",
        "In eighteen ninety seven, J J Thomson found negatively charged particles inside atoms, which we now call electrons. Atoms were not solid spheres after all.",
        "Thomson pictured the atom as a ball of positive charge with electrons stuck in it. People later nicknamed this the plum pudding model.",
        "In nineteen oh nine, Ernest Rutherford fired positively charged alpha particles at a very thin sheet of gold. If the plum pudding idea was right, most particles should have gone straight through.",
        "Some alpha particles did go through, but some were deflected, and a few bounced back. That only makes sense if almost all the positive charge and mass is packed into a tiny nucleus.",
        "Rutherford’s nuclear model put a compact positive nucleus at the centre, with electrons around it. There was a problem: opposite charges attract, so the electrons should fall into the nucleus and the atom should collapse.",
        "In nineteen thirteen, Niels Bohr suggested that electrons occupy fixed shells around the nucleus. Moving in those shells stops the atom collapsing.",
        "Later work showed that the positive charge in the nucleus is carried by protons. In nineteen thirty two, James Chadwick gave evidence for neutral particles in the nucleus: neutrons. That is the particle picture we still teach at G C S E.",
    ],
    [
        {"id": "aims", "cue": "how experiments changed our picture of the atom", "heading": "Lesson aims", "body": "Follow the models from Democritus to Chadwick.", "diagram": lambda im, b: pic.bullets(im, b, ["Dalton’s solid spheres", "Thomson’s electrons", "Rutherford’s nucleus", "Bohr’s shells"])},
        {"id": "demo", "cue": "Democritus suggested that matter is made of tiny particles", "heading": "Democritus", "body": "Tiny indivisible particles with empty space between them.", "diagram": lambda im, b: pic.bullets(im, b, ["About 400 BC", "Particles cannot be cut", "Empty space between them"])},
        {"id": "dalton", "cue": "John Dalton described atoms as solid spheres", "heading": "Dalton", "body": "Solid spheres. Each element has its own type of atom.", "diagram": lambda im, b: pic.formula_card(im, b, ["solid spheres", "fixed ratios in compounds"])},
        {"id": "thomson", "cue": "J J Thomson found negatively charged particles", "heading": "The electron", "body": "In 1897 Thomson found electrons inside atoms.", "diagram": lambda im, b: pic.formula_card(im, b, ["electron  −1", "atoms have smaller parts"])},
        {"id": "plum", "cue": "ball of positive charge with electrons stuck in it", "heading": "Plum pudding", "body": "Positive ball with electrons dotted through it.", "diagram": lambda im, b: pic.formula_card(im, b, ["positive ball", "+ electrons inside"])},
        {"id": "gold", "cue": "fired positively charged alpha particles", "heading": "Gold foil", "body": "Alpha particles at thin gold. Some bounced back.", "diagram": lambda im, b: pic.bullets(im, b, ["Most go through", "Some deflect", "A few bounce back"])},
        {"id": "nucleus", "cue": "packed into a tiny nucleus", "heading": "Nuclear model", "body": "Tiny positive nucleus. Electrons around it.", "diagram": pic.atom},
        {"id": "bohr", "cue": "electrons occupy fixed shells around the nucleus", "heading": "Bohr shells", "body": "Electrons in shells. That stops the atom collapsing.", "diagram": lambda im, b: pic.atom(im, b, 3, "Electrons in shells")},
        {"id": "chadwick", "cue": "James Chadwick gave evidence for neutral particles", "heading": "Protons and neutrons", "body": "Protons carry the positive charge. Chadwick found neutrons.", "diagram": lambda im, b: pic.particle_table(im, b)},
    ],
)

ELEMENTS = _spec(
    "elements-and-isotopes", "Elements and Isotopes", "03", "ELEMENTS",
    [
        "In this lesson we use proton number to identify elements, compare isotopes, and calculate relative atomic mass.",
        "The number of protons decides which element an atom is. Hydrogen has one proton. A neutral hydrogen atom has one electron.",
        "Helium has two protons, so its atomic number is two. A common helium atom also has two neutrons, and a neutral helium atom has two electrons, filling the first shell.",
        "There are just over one hundred known elements. Each has a one or two letter symbol, such as C for carbon, N a for sodium, and F e for iron.",
        "Isotopes are different forms of the same element. They have the same number of protons, but a different number of neutrons, so they have different masses. Chemically they behave in the same way.",
        "Carbon-twelve has six protons and six neutrons. Carbon-thirteen has six protons and seven neutrons. Carbon-thirteen is rarer.",
        "The relative atomic mass of an element is the average mass of its isotopes, taking into account how common each one is.",
        "You add up each isotope mass times its abundance, then divide by the total abundance. If the abundances are percentages, you divide by one hundred.",
        "Here is copper. Copper-sixty three has an abundance of sixty nine point two percent. Copper-sixty five has an abundance of thirty point eight percent.",
        "Sixty nine point two times sixty three is four thousand three hundred and fifty nine point six. Thirty point eight times sixty five is two thousand and two. Add them to get six thousand three hundred and sixty one point six. Divide by one hundred, and the relative atomic mass of copper is sixty three point six, to one decimal place.",
    ],
    [
        {"id": "aims", "cue": "use proton number to identify elements", "heading": "Lesson aims", "body": "Identify elements, compare isotopes, calculate Ar.", "diagram": lambda im, b: pic.bullets(im, b, ["Proton number = element", "Isotopes differ in neutrons", "Ar is a weighted average"])},
        {"id": "hydrogen", "cue": "Hydrogen has one proton", "heading": "Hydrogen", "body": "One proton. A neutral atom has one electron.", "diagram": lambda im, b: pic.nuclear_symbol(im, b, "1", "1", "H", "Hydrogen")},
        {"id": "helium", "cue": "Helium has two protons", "heading": "Helium", "body": "Atomic number 2. Two electrons fill the first shell.", "diagram": lambda im, b: pic.nuclear_symbol(im, b, "4", "2", "He", "Helium")},
        {"id": "symbols", "cue": "one or two letter symbol", "heading": "Element symbols", "body": "C is carbon. Na is sodium. Fe is iron.", "diagram": lambda im, b: pic.three_symbols(im, b, [("12", "6", "C", "carbon"), ("23", "11", "Na", "sodium"), ("56", "26", "Fe", "iron")])},
        {"id": "isotopes", "cue": "Isotopes are different forms of the same element", "heading": "Isotopes", "body": "Same protons, different neutrons. Same chemistry, different mass.", "diagram": lambda im, b: pic.three_symbols(im, b, [("12", "6", "C", "6 n"), ("13", "6", "C", "7 n"), ("14", "6", "C", "8 n")])},
        {"id": "ar", "cue": "The relative atomic mass of an element is the average mass", "heading": "Relative atomic mass", "body": "Average isotope mass, weighted by abundance.", "diagram": lambda im, b: pic.formula_card(im, b, ["Ar = Σ (mass × abundance)", "÷ total abundance"])},
        {"id": "copper", "cue": "Here is copper", "heading": "Copper example", "body": "Cu-63 is 69.2%. Cu-65 is 30.8%.", "diagram": lambda im, b: pic.formula_card(im, b, ["(69.2 × 63) + (30.8 × 65)", "= 6361.6", "÷ 100 = 63.6"])},
    ],
)

PERIODIC = _spec(
    "the-periodic-table", "The Periodic Table", "04", "PERIODIC TABLE",
    [
        "In this lesson we look at how the periodic table is organised, and how groups and periods help us predict chemistry.",
        "In the nineteenth century, Dmitri Mendeleev arranged the known elements and left gaps for elements that had not yet been found.",
        "The modern table is read from left to right and from top to bottom in order of increasing atomic number.",
        "Each box shows the element symbol. Sodium is N a. The atomic number, the proton count, sits at the bottom left. The mass number sits at the top left.",
        "Mendeleev saw that chemical properties repeated. Each time the pattern started again, he began a new row. Those rows are periods.",
        "The vertical columns are groups. Elements in the same group have similar chemical properties.",
        "The far right column is group zero, not group eight. The block of metals between group two and group three does not have those group numbers, so ignore that block when you are counting groups one to seven and group zero.",
        "Elements in a group react in a similar way because they have the same number of electrons in the outer shell. The group number tells you that outer electron count, except for group zero, which has a full outer shell.",
        "Group one metals have one outer electron. They react vigorously with water, and they become more reactive as you go down the group.",
        "Group seven, the halogens, have seven outer electrons. They become less reactive as you go down the group.",
        "Group zero, the noble gases, have full outer shells. Helium has two electrons in its only shell. Argon has eight in its outer shell. They are very unreactive because they do not need to lose or gain electrons.",
        "A zig-zag line from aluminium down towards polonium separates metals on the left from non-metals on the right. Most elements are metals. The block in the middle contains the transition metals.",
        "One exam warning: some tables swap which number is on top. Atomic number is always the smaller of the two numbers.",
    ],
    [
        {"id": "aims", "cue": "how the periodic table is organised", "heading": "Lesson aims", "body": "Groups, periods, outer electrons and trends.", "diagram": pic.table_sketch},
        {"id": "mendeleev", "cue": "Dmitri Mendeleev arranged the known elements", "heading": "Mendeleev", "body": "He organised the elements and left gaps for missing ones.", "diagram": lambda im, b: pic.bullets(im, b, ["Nineteenth century", "Left gaps", "Predicted missing elements"])},
        {"id": "order", "cue": "in order of increasing atomic number", "heading": "Atomic number order", "body": "Left to right, top to bottom, by proton number.", "diagram": pic.table_sketch},
        {"id": "box", "cue": "Each box shows the element symbol", "heading": "A table box", "body": "Symbol, mass number top left, atomic number bottom left.", "diagram": lambda im, b: pic.nuclear_symbol(im, b, "23", "11", "Na", "Sodium")},
        {"id": "periods", "cue": "Those rows are periods", "heading": "Periods", "body": "A new period starts when the property pattern repeats.", "diagram": pic.table_sketch},
        {"id": "groups", "cue": "The vertical columns are groups", "heading": "Groups", "body": "Same group, similar chemistry.", "diagram": lambda im, b: pic.bullets(im, b, ["Group 0 is on the far right", "Skip the middle metals when counting", "Same outer electrons"])},
        {"id": "outer", "cue": "same number of electrons in the outer shell", "heading": "Outer electrons", "body": "Group number matches the outer electron count.", "diagram": lambda im, b: pic.atom(im, b, 2, "Same outer count in a group")},
        {"id": "g1", "cue": "Group one metals have one outer electron", "heading": "Group 1", "body": "One outer electron. More reactive down the group.", "diagram": lambda im, b: pic.formula_card(im, b, ["1 outer electron", "react with water", "more reactive down the group"])},
        {"id": "g7", "cue": "Group seven, the halogens", "heading": "Group 7", "body": "Seven outer electrons. Less reactive down the group.", "diagram": lambda im, b: pic.formula_card(im, b, ["7 outer electrons", "less reactive down the group"])},
        {"id": "g0", "cue": "Group zero, the noble gases", "heading": "Group 0", "body": "Full outer shells. Helium 2, argon 8. Very unreactive.", "diagram": lambda im, b: pic.formula_card(im, b, ["full outer shell", "He 2, Ar 8", "very unreactive"])},
        {"id": "metals", "cue": "separates metals on the left from non-metals", "heading": "Metals and non-metals", "body": "Metals left. Non-metals right. Transition metals in the middle.", "diagram": pic.table_sketch},
        {"id": "exam", "cue": "Atomic number is always the smaller of the two numbers", "heading": "Exam tip", "body": "If the numbers swap place, the smaller one is atomic number.", "diagram": lambda im, b: pic.nuclear_symbol(im, b, "23", "11", "Na", "11 is smaller → atomic number")},
    ],
)

IONS = _spec(
    "ions-and-ionic-bonding", "Ions and Ionic Bonding", "05", "IONIC BONDING",
    [
        "In this lesson we look at how atoms form ions by losing or gaining electrons, and how opposite charges make an ionic bond.",
        "Ions form when atoms lose or gain electrons.",
        "Sodium has one electron in its outer shell. It needs to lose that electron to get a full outer shell. Sodium becomes N a plus, and an electron is released.",
        "Chlorine has seven outer electrons. It needs one more to become stable. Chlorine takes an electron and becomes C l minus.",
        "In practice the electron is transferred from a metal atom to a non-metal atom. The metal forms a positive ion and the non-metal forms a negative ion.",
        "When you draw an ion, put large square brackets around the particle and write the charge at the top right.",
        "Opposite charges attract. That electrostatic attraction is the ionic bond, and it is strong.",
        "In a dot-and-cross diagram we use dots for one atom’s electrons and crosses for the other, so you can see where each electron came from. An arrow can show the transfer.",
        "In an exam you are often asked to draw only the outer shells, which saves time.",
        "Magnesium chloride is M g C l two. Magnesium has two outer electrons and each chlorine needs one. Magnesium transfers one electron to each chlorine.",
        "You get one magnesium two plus ion and two chloride ions. Draw the magnesium ion in the middle and a chloride ion on each side, as they sit in the compound.",
    ],
    [
        {"id": "aims", "cue": "how atoms form ions by losing or gaining electrons", "heading": "Lesson aims", "body": "Ions, electron transfer, and ionic bonds.", "diagram": lambda im, b: pic.bullets(im, b, ["Lose or gain electrons", "Opposite charges attract", "Dot-and-cross diagrams"])},
        {"id": "def", "cue": "Ions form when atoms lose or gain electrons", "heading": "Ions", "body": "Losing or gaining electrons makes an ion.", "diagram": lambda im, b: pic.formula_card(im, b, ["atom  →  ion", "electrons lost or gained"])},
        {"id": "na", "cue": "Sodium has one electron in its outer shell", "heading": "Sodium ion", "body": "Na → Na⁺ + e⁻. Full outer shell after losing one.", "diagram": pic.ion_pair},
        {"id": "cl", "cue": "Chlorine has seven outer electrons", "heading": "Chloride ion", "body": "Cl + e⁻ → Cl⁻.", "diagram": pic.ion_pair},
        {"id": "transfer", "cue": "the electron is transferred from a metal atom", "heading": "Electron transfer", "body": "Metal to non-metal. Positive ion and negative ion.", "diagram": lambda im, b: pic.formula_card(im, b, ["metal  →  positive ion", "non-metal  →  negative ion"])},
        {"id": "draw", "cue": "put large square brackets around the particle", "heading": "Drawing ions", "body": "Brackets around the ion, charge at the top right.", "diagram": pic.mgcl2},
        {"id": "bond", "cue": "That electrostatic attraction is the ionic bond", "heading": "Ionic bond", "body": "Opposite charges attract. The bond is strong.", "diagram": lambda im, b: pic.formula_card(im, b, ["electrostatic attraction", "oppositely charged ions"])},
        {"id": "dotcross", "cue": "In a dot-and-cross diagram", "heading": "Dot and cross", "body": "Dots for one atom, crosses for the other. Outer shells often enough.", "diagram": pic.cl2_share},
        {"id": "mgcl", "cue": "Magnesium chloride is M g C l two", "heading": "Magnesium chloride", "body": "Mg transfers one electron to each chlorine. MgCl₂.", "diagram": pic.mgcl2},
    ],
)

COVALENT = _spec(
    "covalent-bonds", "Covalent Bonds", "06", "COVALENT BONDS",
    [
        "In this lesson we look at covalent bonds, which form when atoms share electrons, and the ways we draw them.",
        "Some atoms form ionic bonds by transferring electrons, for example sodium and chlorine. That makes oppositely charged ions held by electrostatic forces, and both end up with a full outer shell.",
        "Two non-metals cannot both transfer an electron to each other. Two chlorine atoms each need one more electron.",
        "Instead they share a pair of electrons. Each chlorine counts the shared pair, so both have a full outer shell.",
        "We show this with a dot-and-cross diagram. Different marks tell you which atom each electron came from. Unless you are asked for every shell, draw the outer shell only.",
        "A displayed formula uses element symbols joined by lines. Each line is a shared pair. That is useful for larger molecules.",
        "A displayed formula does not show the real shape, so we also use pictures of the arrangement. You do not have to predict the shape in the exam. You do need to recognise common ones.",
        "In ammonia, hydrogen’s first shell holds a maximum of two electrons, so each hydrogen needs one more. Nitrogen’s outer shell holds eight, so nitrogen needs three more.",
        "Nitrogen shares one electron with each of three hydrogens. Every atom then has a full outer shell. The displayed formula is N with three lines to H.",
        "Covalent bonds can make simple molecular substances, such as ammonia, chlorine, water and methane. Inside each molecule the covalent bonds are strong, but the molecules are held to each other by weak intermolecular forces.",
        "They can also make larger structures. Polymers are long chains made from a repeating unit. Giant covalent structures, such as silicon dioxide, diamond and graphite, are regular lattices of atoms.",
    ],
    [
        {"id": "aims", "cue": "covalent bonds, which form when atoms share electrons", "heading": "Lesson aims", "body": "Sharing electrons, diagrams, and types of structure.", "diagram": lambda im, b: pic.bullets(im, b, ["Share a pair of electrons", "Dot-and-cross and displayed formula", "Simple molecules and giant structures"])},
        {"id": "ionic", "cue": "Some atoms form ionic bonds by transferring electrons", "heading": "Ionic recap", "body": "Transfer makes ions. Electrostatic attraction holds them.", "diagram": pic.ion_pair},
        {"id": "share", "cue": "Instead they share a pair of electrons", "heading": "Sharing", "body": "Two chlorines share one pair. Both outer shells are full.", "diagram": pic.cl2_share},
        {"id": "dot", "cue": "We show this with a dot-and-cross diagram", "heading": "Dot and cross", "body": "Marks show which atom the electrons came from.", "diagram": pic.cl2_share},
        {"id": "displayed", "cue": "A displayed formula uses element symbols joined by lines", "heading": "Displayed formula", "body": "A line is a shared pair. Useful for large molecules.", "diagram": lambda im, b: pic.formula_card(im, b, ["Cl—Cl", "one line = one shared pair"])},
        {"id": "shape", "cue": "You do need to recognise common ones", "heading": "Shape", "body": "Recognise common pictures of the arrangement. Do not invent them.", "diagram": pic.ammonia},
        {"id": "nh3", "cue": "In ammonia, hydrogen’s first shell holds a maximum of two", "heading": "Ammonia", "body": "N shares with three H atoms. All outer shells are full.", "diagram": pic.ammonia},
        {"id": "simple", "cue": "simple molecular substances, such as ammonia", "heading": "Simple molecules", "body": "Strong bonds inside. Weak forces between molecules.", "diagram": lambda im, b: pic.bullets(im, b, ["NH3, Cl2, H2O, CH4", "Strong covalent bonds inside", "Weak forces between molecules"])},
        {"id": "giant", "cue": "Giant covalent structures, such as silicon dioxide", "heading": "Larger structures", "body": "Polymers are long chains. Giant structures are lattices.", "diagram": lambda im, b: pic.bullets(im, b, ["Polymers: repeating units", "Giant: diamond, graphite, SiO2"])},
    ],
)

STRUCTURES = _spec(
    "covalent-structures", "Covalent Structures", "07", "COVALENT STRUCTURES",
    [
        "In this lesson we compare the properties of simple molecular substances and giant covalent structures.",
        "Non-metals can join by covalent bonds. Simple molecular substances, such as chlorine and ammonia, are small molecules made of a few covalently bonded atoms.",
        "The covalent bonds inside the molecule are strong. When you melt or boil the substance you do not break those bonds. You break the weak intermolecular forces between molecules.",
        "That is why simple molecules melt and boil at low temperatures. Chlorine boils at minus thirty four degrees Celsius.",
        "Intermolecular forces are individually weak, but larger molecules have more of them, so the attraction is stronger and more energy is needed to separate the molecules.",
        "Going down the halogens, the molecules get bigger. Chlorine, then bromine, then iodine. Melting and boiling points increase. Bromine boils at fifty nine degrees Celsius. Iodine boils at one hundred and eighty four degrees Celsius.",
        "Simple molecular substances do not conduct electricity. There are no free electrons, and the molecules are not charged. To conduct, a substance needs electrons or ions that are free to move.",
        "In a giant covalent structure every atom is covalently bonded in a regular repeating lattice. Diamond, graphite and silicon dioxide are examples.",
        "These structures are much stronger and have much higher melting and boiling points, because you have to break strong covalent bonds to melt them. They generally do not conduct, even when molten, because there are no charged particles free to move. Graphite is the exception: it does conduct electricity.",
        "Silicon dioxide, silica, is silicon and oxygen in a one to two ratio. It is the main component of sand. You do not have to draw the lattice, but you should recognise it.",
    ],
    [
        {"id": "aims", "cue": "properties of simple molecular substances and giant covalent structures", "heading": "Lesson aims", "body": "Melting, boiling, conduction, and giant lattices.", "diagram": lambda im, b: pic.bullets(im, b, ["Simple molecules: weak forces", "Giant lattices: strong bonds", "Graphite conducts"])},
        {"id": "simple", "cue": "Simple molecular substances, such as chlorine and ammonia", "heading": "Simple molecules", "body": "A few atoms joined by covalent bonds.", "diagram": pic.cl2_share},
        {"id": "imf", "cue": "You break the weak intermolecular forces between molecules", "heading": "Intermolecular forces", "body": "Melting breaks forces between molecules, not the covalent bonds.", "diagram": lambda im, b: pic.formula_card(im, b, ["covalent bonds stay", "weak forces break", "low melting point"])},
        {"id": "cl", "cue": "Chlorine boils at minus thirty four degrees Celsius", "heading": "Low boiling points", "body": "Chlorine boils at −34 °C.", "diagram": lambda im, b: pic.formula_card(im, b, ["Cl2   −34 °C"])},
        {"id": "halo", "cue": "Going down the halogens, the molecules get bigger", "heading": "Bigger molecules", "body": "More intermolecular forces. Higher boiling points down the group.", "diagram": lambda im, b: pic.formula_card(im, b, ["Cl2   −34 °C", "Br2    59 °C", "I2    184 °C"])},
        {"id": "conduct", "cue": "Simple molecular substances do not conduct electricity", "heading": "No conduction", "body": "No free electrons. Molecules are not charged.", "diagram": lambda im, b: pic.bullets(im, b, ["Need free electrons or ions", "Simple molecules have neither"])},
        {"id": "giant", "cue": "every atom is covalently bonded in a regular repeating lattice", "heading": "Giant structures", "body": "Diamond, graphite, silicon dioxide.", "diagram": lambda im, b: pic.lattice(im, b, "Regular covalent lattice")},
        {"id": "high", "cue": "you have to break strong covalent bonds to melt them", "heading": "High melting points", "body": "Strong bonds throughout. Graphite is the conducting exception.", "diagram": lambda im, b: pic.bullets(im, b, ["Break covalent bonds to melt", "Usually no conduction", "Graphite does conduct"])},
        {"id": "silica", "cue": "Silicon dioxide, silica, is silicon and oxygen", "heading": "Silicon dioxide", "body": "SiO2. Main component of sand. Recognise the structure.", "diagram": lambda im, b: pic.formula_card(im, b, ["SiO2", "silicon : oxygen = 1 : 2"])},
    ],
)

METALLIC = _spec(
    "metallic-bonding", "Metallic Bonding", "08", "METALLIC BONDING",
    [
        "In this lesson we look at metallic bonding, the properties of metals, and why alloys are harder than pure metals.",
        "A metal plus a non-metal can form ionic bonding. Two non-metals can form covalent bonding. Metal atoms with other metal atoms form metallic bonding.",
        "A solid metal is a giant structure of atoms in a regular pattern.",
        "The atoms give up their outer-shell electrons. Those electrons are shared with all the other atoms in the metal, so the atoms become positive ions.",
        "The shared electrons are free to move. We call them delocalised electrons. The electrostatic attraction between the positive ions and the delocalised electrons holds the metal together. That attraction is metallic bonding.",
        "Metallic bonds are strong, so most metals have high melting and boiling points and are solid at room temperature.",
        "The delocalised electrons carry electrical current and thermal energy, so metals conduct electricity and heat well.",
        "Metals are malleable. They can be bent or hammered into shape, including thin sheets. In a pure metal the regular layers can slide over one another.",
        "An alloy contains two or more different elements, usually by mixing metals, and sometimes a metal with a non-metal.",
        "The atoms are different sizes, so they disrupt the regular layers. The layers can no longer slide easily, and the alloy is much harder than the pure metal.",
        "Steel is mostly iron with about one to two percent carbon. Extra metals such as chromium, manganese or vanadium can be added. The extra hardness is why steel is used in cars and in other demanding structures.",
    ],
    [
        {"id": "aims", "cue": "metallic bonding, the properties of metals", "heading": "Lesson aims", "body": "Delocalised electrons, properties, and alloys.", "diagram": lambda im, b: pic.bullets(im, b, ["Metal + metal", "Delocalised electrons", "Alloys are harder"])},
        {"id": "types", "cue": "Metal atoms with other metal atoms form metallic bonding", "heading": "Three bond types", "body": "Ionic, covalent, metallic.", "diagram": lambda im, b: pic.formula_card(im, b, ["metal + non-metal → ionic", "non-metal + non-metal → covalent", "metal + metal → metallic"])},
        {"id": "lattice", "cue": "A solid metal is a giant structure of atoms", "heading": "Metal lattice", "body": "Atoms packed in a regular pattern.", "diagram": pic.lattice},
        {"id": "deloc", "cue": "We call them delocalised electrons", "heading": "Delocalised electrons", "body": "Outer electrons are shared and free to move. Positive ions remain.", "diagram": lambda im, b: pic.formula_card(im, b, ["positive ions", "+ delocalised electrons", "= metallic bonding"])},
        {"id": "strong", "cue": "Metallic bonds are strong", "heading": "High melting points", "body": "Most metals are solid at room temperature.", "diagram": pic.lattice},
        {"id": "conduct", "cue": "metals conduct electricity and heat well", "heading": "Conduction", "body": "Delocalised electrons carry current and thermal energy.", "diagram": lambda im, b: pic.formula_card(im, b, ["free electrons", "conduct heat and electricity"])},
        {"id": "malleable", "cue": "Metals are malleable", "heading": "Malleable", "body": "Layers in a pure metal can slide. Metals can be hammered into sheets.", "diagram": pic.lattice},
        {"id": "alloy", "cue": "An alloy contains two or more different elements", "heading": "Alloys", "body": "Different sized atoms stop layers sliding. Harder than pure metal.", "diagram": pic.alloy},
        {"id": "steel", "cue": "Steel is mostly iron with about one to two percent carbon", "heading": "Steel", "body": "Iron plus 1–2% carbon. Extra metals can be added.", "diagram": lambda im, b: pic.formula_card(im, b, ["mostly iron", "1–2% carbon", "harder than pure iron"])},
    ],
)

SPECS = {
    spec["slug"]: spec
    for spec in (THE_ATOM, ATOMIC_THEORY, ELEMENTS, PERIODIC, IONS, COVALENT, STRUCTURES, METALLIC)
}
