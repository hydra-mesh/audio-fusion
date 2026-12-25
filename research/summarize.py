"""Summarize speech cases from the tab-separated file on stdin."""
import csv
import sys

rows = list(csv.DictReader(sys.stdin, delimiter='\t'))
print('| Path | A WER % | B WER % | AB WER % | A hits / 14 in AB | B hits / 11 in AB | Errors / 50 | Del | Ins | Duplicate excess |')
print('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
for mode in ('left','right','naive','equal','adaptive','pre','post'):
    cases = [r for r in rows if r['id'].endswith('-'+mode) and '-noise-' not in r['id']]
    assert len(cases) == 6

    def total(column, group=None):
        return sum(int(r[column]) for r in cases if not group or r['id'].split('-')[1] == group)

    def wer(group):
        return format(100 * total('errors',group) / total('words',group), '.1f')

    values = [mode, wer('A'), wer('B'), wer('AB'), total('A_hits','AB'), total('B_hits','AB'),
              total('errors'), total('del'), total('ins'), total('duplicate_excess')]
    print('|', ' | '.join(map(str, values)), '|')
