import os

# The API parallelizes CPU work with its own process pool. Bundled OpenMP (pydivsufsort) and
# OpenBLAS (numpy) would otherwise start one thread per logical CPU in every process and spin
# them on small inputs. Both read these variables when they load, so set them before any
# submodule import; an explicit environment value still wins.
for _variable in ('OMP_NUM_THREADS', 'OPENBLAS_NUM_THREADS'):
    os.environ.setdefault(_variable, '1')
