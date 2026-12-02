# Paired bootstrap for the Elyum performance evaluation

This directory reproduces the supplementary statistical analysis of the measured
Elyum/native pairs. It contains the input data, the analysis script and its saved
outputs. It does not start HTTP applications or rerun the measurements.

## Inputs and scope

- `summary.csv`: 200 valid measured executions, forming 100 complete pairs.
- `paired-bootstrap.py`: percentile bootstrap applied to whole pairs within each
  host/scenario/concurrency group.
- `bootstrap-paired.csv`: the saved relative effects and 95% intervals.
- `metadata.json`: units of resampling, seed, versions and SHA-256 checksums.
- `requirements.txt`: the NumPy version used by the analysis.

The input CSV is byte-identical to the performance summary used in the thesis.
Its SHA-256 is
`6570643cce84aa314d26eab4e389b0b1d81f87b602f76adb7310e42505e1b437`.
The reference applications used for those measurements were identified locally
as `evaluation-baseline-v2`, commit
`48f5d3a930dbf93badacfddd848884399c936fc8`. Publishing this analysis does not
assert that the repository's current default branch matches that measured code.

The analysis was added after data collection. It preserves the original
observations. For each pair the effect is `Elyum/native - 1`, rather than a ratio
of aggregated means or medians. There are ten groups of ten pairs each.

The script draws 10,000 samples with replacement in each group, using seed
`20261025` and NumPy's PCG64 generator. Both members of a pair remain together.
The same sampled indices are used for each metric and both statistics within a
group. The interval endpoints are the 2.5th and 97.5th percentiles, with linear
interpolation.

Intervals are reported separately for the mean and median of the per-pair
effects. They have no multiple-comparison adjustment. Zero native denominators
produce an explicit undefined result; no pair is removed. These intervals
describe the observed repetitions and are not a general ranking of frameworks.

## Reproduce

The saved outputs were produced with Python 3.12.16 and NumPy 2.3.5.
From the repository root, install the dependency in a Python environment:

```sh
python3 -m pip install -r packages/evaluation/reproduction/e3-bootstrap/requirements.txt
```

Write regenerated outputs to a separate directory:

```sh
python3 packages/evaluation/reproduction/e3-bootstrap/paired-bootstrap.py \
  packages/evaluation/reproduction/e3-bootstrap/summary.csv \
  /tmp/elyum-bootstrap-results
```

Compare the regenerated CSV with the saved result:

```sh
cmp packages/evaluation/reproduction/e3-bootstrap/bootstrap-paired.csv \
  /tmp/elyum-bootstrap-results/bootstrap-paired.csv
```

The script validates the 200 executions, uniqueness and completeness of pairs,
their grouping and repetitions, and finite metric values. The expected output
contains 240 rows: 160 calculated rows and 80 explicitly undefined rows for
metrics with zero native denominators. The script does not modify the input CSV.
