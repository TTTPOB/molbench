#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""docstring."""

# PMID: 22645496

# https://www.genome.jp/kegg/catalog/org_list.html

from typing import Dict


# PMID: 6390186
# PMID: 11589713


start: Dict[str, Dict[str, float]] = {
    "sce": {"ATG": 1.000, "TTG": 0.069, "ATA": 0.005},
    "eco": {},
}


# Zhang, S. P., Zubay, G., & Goldman, E. (1991).
# Low-usage codons in Escherichia
# coli, yeast, fruit fly and primates. Gene, 105(1), 61–72.
# https://www.embl.de/pepcore/pepcore_services/cloning/choice_expression_systems/codons8
# AGG ACG         CGA CGG CGC CCG CTC GCG


rare_codons = {
    "sce": ["CGA", "CGG", "CGC", "CCG", "CTC", "GCG"],
    "eco": ["AGG", "AGA", "ATA", "CTA", "CGA", "CGG", "CCC", "TCG"],
}

stop: Dict[str, Dict[str, float]] = {
    "sce": {"TAA": 0.470, "TAG": 0.230, "TGA": 0.300},
    "eco": {},
}


n_end: Dict[str, Dict[str, str]] = {
    "sce": {
        "Val": ">30 h",
        "Met": ">30 h",
        "Gly": ">30 h",
        "Pro": ">5 h",
        "Ala": ">30 h",
        "Ser": ">30 h",
        "Thr": ">30 h",
        "Cys": ">30 h",
        "Ile": "30 min",
        "Glu": "30 min",
        "His": "3 min",
        "Tyr": "10 min",
        "Gln": "10 min",
        "Asp": "3 min",
        "Asn": "3 min",
        "Phe": "3 min",
        "Leu": "3 min",
        "Trp": "3 min",
        "Lys": "3 min",
        "Arg": "2 min",
    },
    "eco": {},
}
