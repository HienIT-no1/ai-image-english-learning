"""Extract numbered bilingual PDF cells using their page coordinates."""
import hashlib
import json
import re
import unicodedata
from collections import Counter
from pathlib import Path

import pdfplumber

ROOT = Path(__file__).resolve().parent
SOURCE = Path(r'D:\Data\Tu_vung_TOEIC_Listening_Tieng_Viet_va_Loai_Tu.pdf')


def normalize(value):
    return re.sub(r'\s+', ' ', unicodedata.normalize('NFC', value)).strip()


def main():
    all_rows, pages = [], []
    with pdfplumber.open(SOURCE) as pdf:
        for page_number, page in enumerate(pdf.pages, 1):
            header = page.crop((0, 0, page.width, 95)).extract_text() or ''
            match = re.search(r'TEST\s*(\d+)', header)
            assert match, (page_number, header)
            test = int(match[1])
            words = page.extract_words()
            anchors = [w for w in words if w['text'].isdigit()
                       and 95 < w['top'] < 805
                       and (35 <= w['x0'] < 49 or 303 <= w['x0'] < 317)]
            assert len(anchors) == 80, (page_number, len(anchors))
            raw_tops = sorted({round(rect['top'], 3) for rect in page.rects
                               if rect['top'] > 85 and 17 < rect['height'] < 18
                               and (35 <= rect['x0'] < 37 or 303 <= rect['x0'] < 305)
                               and rect['width'] > 10})
            row_tops = []
            for value in raw_tops:
                if not row_tops or value - row_tops[-1] > 0.5:
                    row_tops.append(value)
            assert len(row_tops) == 40, (page_number, row_tops)
            page_rows = []
            for anchor in anchors:
                number = int(anchor['text'])
                row_index = (number - 1) % 40
                top = row_tops[row_index] - 0.05
                bottom = row_tops[row_index + 1] - 0.05 if row_index < 39 else top + 17.7
                offset = 0 if number <= 40 else 267.55
                english_box = (51 + offset, top, 170 + offset, bottom)
                meaning_box = (174 + offset, top, 293 + offset, bottom)
                word = normalize(page.crop(english_box).extract_text(x_tolerance=1.5) or '')
                typed_meaning = normalize(page.crop(meaning_box).extract_text(x_tolerance=1.5) or '')
                typed = re.fullmatch(r'\(([^)]+)\)\s*(.+)', typed_meaning)
                assert typed, (page_number, number, word, typed_meaning)
                pos, meaning = typed.groups()
                assert word and meaning and len(word) <= 100, (page_number, number, word)
                row = {'page': page_number, 'test': test, 'number': number, 'word': word,
                       'pos_source': pos, 'meaning_vi': meaning}
                page_rows.append(row)
            page_rows.sort(key=lambda row: row['number'])
            assert [row['number'] for row in page_rows] == list(range(1, 81))
            pages.append({'page': page_number, 'test': test, 'rows': len(page_rows)})
            all_rows.extend(page_rows)
    # Each test is printed twice; compare every word, POS, and meaning, not just counts.
    distinct_test_rows = []
    for test in range(1, 11):
        group = [row for row in all_rows if row['test'] == test]
        assert len(group) == 160
        left, right = group[:80], group[80:]
        for a, b in zip(left, right):
            assert {k: v for k, v in a.items() if k != 'page'} == {k: v for k, v in b.items() if k != 'page'}, (a, b)
        distinct_test_rows.extend(left)
    unique = {}
    for row in distinct_test_rows:
        key = normalize(row['word']).casefold()
        item = unique.setdefault(key, {'word': row['word'], 'senses': [], 'occurrences': []})
        sense = {'pos_source': row['pos_source'], 'meaning_vi': row['meaning_vi']}
        if sense not in item['senses']:
            item['senses'].append(sense)
        item['occurrences'].append({k: row[k] for k in ('test', 'number', 'page')})
    output = {
        'source': str(SOURCE), 'source_sha256': hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
        'pages': pages, 'printed_rows': len(all_rows), 'test_rows': len(distinct_test_rows),
        'unique_words': len(unique), 'words': list(unique.values()), 'rows': distinct_test_rows,
        'paired_pages_identical': True,
    }
    (ROOT / 'extracted_vocabulary.json').write_text(json.dumps(output, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({k: output[k] for k in ('printed_rows','test_rows','unique_words','paired_pages_identical')}))
    print('POS', json.dumps(dict(Counter(r['pos_source'] for r in distinct_test_rows)), ensure_ascii=True))
    print('MULTIPLE_SENSES', json.dumps([w for w in unique.values() if len(w['senses'])>1],ensure_ascii=True))
    print('NON_ASCII', json.dumps([w['word'] for w in unique.values() if not w['word'].isascii()],ensure_ascii=True))


if __name__ == '__main__':
    main()
