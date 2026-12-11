"""Standard extension build; same two binding extensions and native sources as 2.3.0.

OpenCloning omits upstream's make/install/CLI-copy hooks. No patched source is
synthesized during build, and no generated C or executable is maintained.
"""

import sys
from Cython.Build import cythonize
from setuptools import Extension, setup

native = "primer3/src/libprimer3"
flags = [] if sys.platform == "win32" else ["-Wno-error=declaration-after-statement", "-Wno-unused-function"]
sources = [
    "dpal.c",
    "libprimer3flex.c",
    "oligotm.c",
    "p3_seq_lib.c",
    "read_boulder.c",
    "thalflex.c",
    "thal_parameters.c",
]
if sys.platform != "win32":
    sources.append("masker.c")

setup(
    ext_modules=cythonize(
        [
            Extension(
                "primer3.p3helpers", ["primer3/p3helpers.pyx"], include_dirs=["primer3"], extra_compile_args=flags
            ),
            Extension(
                "primer3.thermoanalysis",
                ["primer3/thermoanalysis.pyx"] + [f"{native}/{name}" for name in sources],
                include_dirs=["primer3/src", native, f"{native}/klib"],
                extra_compile_args=flags,
            ),
        ],
        build_dir="build/cython",
        compiler_directives={"language_level": "3", "c_string_encoding": "utf-8"},
    )
)
