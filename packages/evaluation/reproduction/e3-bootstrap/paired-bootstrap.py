"""Supplemental post-collection paired percentile bootstrap; never alters official data.
Usage: python3 paired-bootstrap.py [input_csv] [output_directory]
"""
from pathlib import Path
from collections import defaultdict
import csv, hashlib, json, platform, sys
import numpy as np

HERE = Path(__file__).resolve().parent
SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / 'summary.csv'
OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else HERE
OUT.mkdir(parents=True, exist_ok=True)
SEED, RESAMPLES = 20261025, 10000
METRICS = ['throughput', 'meanLatencyMs', 'p50Ms', 'p95Ms', 'p99Ms',
           'serverCpuPercent', 'serverRssMedianKiB', 'serverRssMaxKiB',
           'unexpectedStatuses', 'transportErrors', 'unexpectedStatusRate', 'transportErrorRate']
rows = list(csv.DictReader(SOURCE.open()))
if len(rows) != 200 or any(r['state'] != 'VALID' for r in rows):
    raise ValueError('Expected the complete 200-row official VALID campaign.')
if len({r['id'] for r in rows}) != len(rows):
    raise ValueError('Duplicate execution.')
pairs = defaultdict(dict)
for row in rows:
    if row['treatment'] in pairs[row['pairId']]:
        raise ValueError('Duplicate treatment within pair.')
    pairs[row['pairId']][row['treatment']] = row
if len(pairs) != 100:
    raise ValueError('Expected 100 complete adjacent pairs.')
groups = defaultdict(list)
for pid, pair in sorted(pairs.items()):
    host, e, n = ('fastify','EF','FN') if 'EF' in pair else ('express','EE','EN')
    if set(pair) != {e,n}:
        raise ValueError('Incomplete or mismatched pair: '+pid)
    er, nr = pair[e], pair[n]
    if any(er[k] != nr[k] for k in ['scenario','concurrency','repetition','blockId','pairId']):
        raise ValueError('Pair mismatch: '+pid)
    key = (host, er['scenario'], int(er['concurrency']))
    groups[key].append((int(er['repetition']), pid, er, nr))
if len(groups) != 10 or any(len(g) != 10 for g in groups.values()):
    raise ValueError('Expected ten groups of ten pairs.')
rng = np.random.Generator(np.random.PCG64(SEED))
result = []
for (host, scenario, c), group in sorted(groups.items()):
    group.sort()
    if [g[0] for g in group] != list(range(1,11)):
        raise ValueError('Missing repetition.')
    # Identical pair indices are used for every metric and both statistics in a group.
    idx = rng.integers(0, len(group), size=(RESAMPLES, len(group)))
    for metric in METRICS:
        e = np.array([float(g[2][metric]) for g in group])
        n = np.array([float(g[3][metric]) for g in group])
        if not np.isfinite(e).all() or not np.isfinite(n).all():
            raise ValueError('Nonfinite observed metric.')
        zero = n == 0
        for statistic, fn in [('mean', np.mean), ('median', np.median)]:
            row = {'host':host,'scenario':scenario,'concurrency':c,'metric':metric,
                   'statistic':statistic,'n_pairs':len(group),'seed':SEED,'resamples':RESAMPLES,
                   'point_relative':None,'ci95_lower_relative':None,'ci95_upper_relative':None,
                   'zero_native_denominators':int(zero.sum()),'status':'UNDEFINED_ZERO_DENOMINATOR' if zero.any() else 'CALCULATED'}
            if not zero.any():
                relative = e / n - 1
                point = float(fn(relative))
                samples = fn(relative[idx], axis=1)
                lo, hi = np.quantile(samples, [0.025,0.975], method='linear')
                row.update(point_relative=point, ci95_lower_relative=float(lo), ci95_upper_relative=float(hi))
            result.append(row)
with (OUT/'bootstrap-paired.csv').open('w', newline='') as f:
    w=csv.DictWriter(f,fieldnames=list(result[0])); w.writeheader();w.writerows(result)
metadata = {'status':'POST_COLLECTION_SUPPLEMENT_FOR_AUTHOR_REVIEW','changesOfficialReports':False,
            'sourceSha256':hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
            'sourceRows':len(rows),'completePairs':len(pairs),'groups':len(groups),
            'seed':SEED,'rng':'numpy.random.Generator(PCG64)','resamples':RESAMPLES,
            'confidence':0.95,'interval':'percentile','quantileInterpolation':'linear',
            'unitOfResampling':'whole Elyum/native pair, within host/scenario/concurrency',
            'statistics':['mean of per-pair relative effects','median of per-pair relative effects'],
            'relativeEffect':'Elyum/native - 1; not ratio of aggregate means or medians',
            'undefinedRule':'any zero native denominator keeps the whole metric group undefined; no pair discarded',
            'multiplicity':'pointwise intervals; no simultaneous/multiple-comparison correction',
            'versions':{'python':platform.python_version(),'numpy':np.__version__},
            'resultRows':len(result),'calculatedRows':sum(r['status']=='CALCULATED' for r in result),
            'undefinedRows':sum(r['status']!='CALCULATED' for r in result),
            'resultsSha256':hashlib.sha256((OUT/'bootstrap-paired.csv').read_bytes()).hexdigest()}
(OUT/'metadata.json').write_text(json.dumps(metadata, ensure_ascii=False, indent=2)+'\n')
print(json.dumps(metadata, ensure_ascii=False))
