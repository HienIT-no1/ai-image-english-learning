"""Publish only the licensed vocabulary addition, attribution and license texts."""
import json
import shutil
from pathlib import Path

ROOT=Path(__file__).resolve().parent
dest=ROOT.parents[1]/'web/public/data'
dest.mkdir(parents=True,exist_ok=True)
data=json.loads((ROOT/'selected_words.json').read_text(encoding='utf-8'))
data['attribution']={
    'dictionary':'Vietnamese Wiktionary contributors, extracted by Kaikki.org / Wiktextract',
    'dictionary_url':'https://kaikki.org/viwiktionary/',
    'frequency':'hermitdave/FrequencyWords; OpenSubtitles 2018',
    'frequency_url':'https://github.com/hermitdave/FrequencyWords',
    'pronunciation':'Wiktionary or CMUdict; Copyright (C) 1993-2015 Carnegie Mellon University',
    'changes':'LensLearn filtering, normalized spelling, sense selection, editorial corrections, ARPABET-to-IPA conversion; original bilingual examples.',
    'license_url':'https://creativecommons.org/licenses/by-sa/4.0/',
    'credits_url':'/data/ATTRIBUTION.md','cmudict_license_url':'/data/CMUdict-LICENSE.txt',
    'notice':'Source authors do not endorse LensLearn. Retain attribution and share adapted dictionary data under CC BY-SA 4.0; retain CMUdict notices.'}
(dest/'common-vocabulary.json').write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf-8')
for source,name in [(ROOT/'ATTRIBUTION.md','ATTRIBUTION.md'),
                    (ROOT/'sources/CC-BY-SA-4.0.txt','CC-BY-SA-4.0.txt'),
                    (ROOT.parent/'vocabulary-pack/sources/LICENSE','CMUdict-LICENSE.txt')]:
    shutil.copyfile(source,dest/name)
print(json.dumps({'public_data_files':[p.name for p in dest.iterdir()],'new_words':len(data['new_words'])}))
