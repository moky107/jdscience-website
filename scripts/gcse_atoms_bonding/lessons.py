"""Topic 1 atoms-and-bonding videos: one original 2D lesson plus seven uploaded samples."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Lesson:
    slug: str
    title: str
    subtitle: str
    filename: str
    description: str
    number: str


LESSONS: tuple[Lesson, ...] = (
    Lesson(
        slug="the-atom",
        title="The Atom",
        subtitle="Particles, nuclear symbols and numbers",
        filename="jdscience-the-atom-1080p.mp4",
        description="Protons, neutrons and electrons, nuclear symbols, isotopes, electron shells and how an atom forms a positive ion, with 2D diagrams.",
        number="01",
    ),
    Lesson(
        slug="atomic-theory",
        title="Atomic Theory",
        subtitle="From Democritus to Chadwick",
        filename="jdscience-atomic-theory-1080p.mp4",
        description="How experiments changed the atomic model, from Dalton’s spheres to Rutherford’s nucleus, Bohr’s shells and Chadwick’s neutron.",
        number="02",
    ),
    Lesson(
        slug="elements-and-isotopes",
        title="Elements and Isotopes",
        subtitle="Proton number, symbols and relative atomic mass",
        filename="jdscience-elements-and-isotopes-1080p.mp4",
        description="Identify elements from proton number, compare isotopes, and calculate relative atomic mass from percentage abundance.",
        number="03",
    ),
    Lesson(
        slug="the-periodic-table",
        title="The Periodic Table",
        subtitle="Groups, periods and predicting reactivity",
        filename="jdscience-the-periodic-table-1080p.mp4",
        description="How the periodic table is organised, including Mendeleev, groups, periods, outer electrons and trends in reactivity.",
        number="04",
    ),
    Lesson(
        slug="ions-and-ionic-bonding",
        title="Ions and Ionic Bonding",
        subtitle="Electron transfer, charges and formulae",
        filename="jdscience-ions-and-ionic-bonding-1080p.mp4",
        description="How atoms form ions by transferring electrons, then how opposite charges make ionic compounds such as NaCl and MgCl2.",
        number="05",
    ),
    Lesson(
        slug="covalent-bonds",
        title="Covalent Bonds",
        subtitle="Shared pairs, diagrams and molecules",
        filename="jdscience-covalent-bonds-1080p.mp4",
        description="Covalent bonds as shared pairs of electrons, including dot-and-cross diagrams for chlorine and ammonia.",
        number="06",
    ),
    Lesson(
        slug="covalent-structures",
        title="Covalent Structures",
        subtitle="Small molecules versus giant networks",
        filename="jdscience-covalent-structures-1080p.mp4",
        description="Why simple molecules melt easily, why giant covalent structures do not, and why graphite conducts when diamond does not.",
        number="07",
    ),
    Lesson(
        slug="metallic-bonding",
        title="Metallic Bonding",
        subtitle="Delocalised electrons, properties and alloys",
        filename="jdscience-metallic-bonding-1080p.mp4",
        description="Metallic bonding, why metals conduct and bend, and how alloying makes metals such as steel harder.",
        number="08",
    ),
)

BY_SLUG = {lesson.slug: lesson for lesson in LESSONS}
