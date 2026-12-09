"""Select high-frequency English headwords with real Vietnamese dictionary data."""
from __future__ import annotations

import csv
import gzip
import hashlib
import importlib.util
import json
import re
import unicodedata
from collections import Counter
from pathlib import Path
from urllib.parse import quote

ROOT=Path(__file__).resolve().parent
POS={'noun':'noun','verb':'verb','adj':'adjective','adv':'adverb','prep':'preposition',
     'pron':'pronoun','det':'determiner','article':'article','conj':'conjunction',
     'intj':'interjection','num':'numeral','particle':'particle'}
LABEL={'noun':'n.','verb':'v.','adjective':'adj.','adverb':'adv.','preposition':'prep.',
       'pronoun':'pron.','determiner':'det.','article':'art.','conjunction':'conj.',
       'interjection':'interj.','numeral':'num.','particle':'part.'}
BLOCKED_TAGS={'obsolete','archaic','rare','vulgar','offensive','derogatory','slang',
              'form-of','alt-of','abbreviation','initialism','acronym','misspelling'}
BLOCKED_WORDS=set('fuck fucking fucked fucker motherfucker shit bullshit bitch bastard asshole arse cunt dick cock nigger faggot gonna wanna gotta ain yep nope yeah um uh hmm shh eh nah'.split())
BLOCKED_WORDS.update('damn ass ya jo caesar napoleon george john charlie sam don em ooh freaked'.split())
CASE_EXCEPTIONS=set('I Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December English Vietnamese'.split())
META=re.compile(r'(?:\{\{|\}\}|\[\[|\]\]|<[^>]+>|__NO|\b(?:past participle|plural of|alternative form|inflection of)\b)',re.I)
VN_BAD=re.compile(r'\b(?:tục tĩu|thô tục|miệt thị|từ cổ|ít dùng|từ lóng|viết sai|biến thể của|số nhiều|quá khứ của|chia ở|ngôi thứ|phân từ|động tính từ|người da đỏ)\b',re.I)
CATEGORY_BAD=re.compile(r'từ (?:mang nghĩa cổ|cổ|lóng|tục|miệt thị|ít dùng)|dạng (?:chia|biến)|lỗi chính tả',re.I)
# Do not count conjugations with copied lemma definitions as additional vocabulary.
INFLECTED=set('am is are was were been being has had having does did done doing went gone going got gotten gets getting said says saying took taken taking gave given giving came coming saw seen seeing knew known knowing thought told brought bought caught felt found heard held kept left lost made meant met paid ran running read slept sold spoke spoken stood taught understood wore worn won wrote written knives wives wolves children men women teeth feet mice geese oxen'.split())
INFLECTED.update('comes lives sent swore sworn broke ridden drove thrown ate eaten fell flown grew grown hung hid hidden led lent lay lain rang risen rode rose sank sunk sang sung sat shook shaken stole stolen stuck struck swept tore torn blew blown bent bound dealt drew drawn dreamt fed fled fought forgave forgotten froze frozen laid leapt lit quit sought spent split spread sprang sprung stank stunk swam swum wept withdrew withdrawn wrung awoke awoken'.split())


def sense_key(value):
    return norm(value).casefold().strip(' .;:!?')


def norm(value):
    return re.sub(r'\s+',' ',unicodedata.normalize('NFC',value or '')).strip()


def valid_gloss(value,word):
    value=norm(value)
    if len(value)<2 or len(value)>500 or META.search(value) or VN_BAD.search(value):return None
    # Reject unresolved references, lists of alternative forms and English-only glosses.
    if value.casefold().strip(' .;:')==word.casefold():return None
    if not any('\u00c0'<=c<='\u1ef9' for c in value):return None
    if re.match(r'^[\s,(]*(?:như[ )]|xem |x\. |dùng như |cách viết |viết tắt |dạng |số nhiều |quá khứ |từ viết tắt )',value,re.I):return None
    return value


def main():
    module_spec=importlib.util.spec_from_file_location('lenslearn_ipa',ROOT.parent/'vocabulary-pack/build_pack.py')
    ipa_module=importlib.util.module_from_spec(module_spec)
    module_spec.loader.exec_module(ipa_module)
    cmu,onsets=ipa_module.read_dictionary()
    authored=json.loads((ROOT.parent/'vocabulary-pack/vocabulary.json').read_text(encoding='utf-8'))
    authored_words={norm(w['word']).casefold():w for w in authored['words']}
    editorial={}
    with (ROOT/'editorial_senses.tsv').open(encoding='utf-8',newline='') as f:
        for row in csv.DictReader(f,delimiter='\t'):
            editorial.setdefault(row['word'].casefold(),[]).append(row)
    previous=json.loads((ROOT/'catalog_before.json').read_text(encoding='utf-8'))
    existing={norm(row['word']).casefold():row for row in previous['tables']['vocabularies']}
    assert len(existing)==len(previous['tables']['vocabularies']), 'Existing duplicates need review'
    frequencies={}
    for rank,line in enumerate((ROOT/'sources/en_50k.txt').read_text(encoding='utf-8').splitlines(),1):
        word,count=line.rsplit(' ',1)
        frequencies[word.casefold()]={'rank':rank,'count':int(count)}
    index={};excluded=Counter();entry_count=0
    with gzip.open(ROOT/'sources/viwiktionary.jsonl.gz','rt',encoding='utf-8') as source:
        for line in source:
            row=json.loads(line)
            if row.get('lang_code')!='en':continue
            entry_count+=1
            display=norm(row.get('word'));word=display.casefold()
            if word not in frequencies and word not in existing:continue
            if not re.fullmatch('[a-z]{2,24}',word) and word not in {'a','i'}:excluded['non_simple_headword']+=1;continue
            if display!=display.lower() and display not in CASE_EXCEPTIONS:excluded['proper_name_case']+=1;continue
            if row.get('pos') not in POS:excluded['unsupported_pos']+=1;continue
            if word in BLOCKED_WORDS:excluded['unsuitable_starter_register']+=1;continue
            if set(row.get('tags',[]))&BLOCKED_TAGS:excluded['entry_register_or_form']+=1;continue
            pos=POS[row['pos']]
            item=index.setdefault(word,{'word':display,'lookup_key':word,'senses':[],'ipa_candidates':[],
                                       'source_url':f'https://vi.wiktionary.org/wiki/{quote(display,safe="")}#Tiếng_Anh',
                                       'license':'CC-BY-SA-4.0','frequency':frequencies.get(word),
                                       'source_categories':[]})
            for sound in row.get('sounds',[]):
                ipa=norm(sound.get('ipa',''))
                if ipa and 2<len(ipa)<=100 and ipa.startswith(('/','[')) and ipa.endswith(('/',']')) and '\n' not in ipa:
                    if ipa not in item['ipa_candidates']:item['ipa_candidates'].append(ipa)
            for sense in row.get('senses',[]):
                if (set(sense.get('tags',[]))&BLOCKED_TAGS or sense.get('form_of') or sense.get('alt_of')
                        or any(CATEGORY_BAD.search(c) for c in sense.get('categories',[]))):
                    excluded['sense_register_or_form']+=1;continue
                for gloss in sense.get('glosses',[]):
                    gloss=valid_gloss(gloss,word)
                    if not gloss:excluded['invalid_gloss']+=1;continue
                    value={'part_of_speech':pos,'meaning_vi':gloss}
                    if value not in item['senses']:item['senses'].append(value)
                for category in sense.get('topics',[]):
                    if category not in item['source_categories']:item['source_categories'].append(category)
    candidates=[]
    for key,item in index.items():
        if key in editorial:
            item['senses']=[{'part_of_speech':s['part_of_speech'],'meaning_vi':s['meaning_vi']} for s in editorial[key]]
            item['word']=editorial[key][0]['word']
            item['meaning_source']='LensLearn editorial correction'
            item['source_url']=f'https://vi.wiktionary.org/wiki/{quote(item["word"],safe="")}#Tiếng_Anh'
        if key in INFLECTED and key not in existing and key not in authored_words:
            excluded['conjugated_or_plural_headword']+=1;continue
        # Drop a regular inflection only if its definition is actually copied from a base.
        bases=[]
        if key.endswith('ies'):bases.append(key[:-3]+'y')
        if key.endswith('es'):bases.append(key[:-2])
        if key.endswith('s'):bases.append(key[:-1])
        if key.endswith('ed'):bases.extend([key[:-2],key[:-1],key[:-3]+'y'])
        if key.endswith('ing'):bases.extend([key[:-3],key[:-3]+'e',key[:-4]])
        signatures={sense_key(s['meaning_vi']) for s in item['senses']}
        copied=any(b in index and b!=key and signatures and len(signatures & {
            sense_key(s['meaning_vi']) for s in index[b]['senses']})/len(signatures)>=0.6 for b in bases)
        if copied and key not in existing and key not in editorial and key not in authored_words:
            excluded['copied_inflection_definition']+=1;continue
        if not item['senses']:excluded['no_valid_sense']+=1;continue
        if not item['ipa_candidates'] and key in cmu:
            item['ipa_candidates']=['/'+ipa_module.to_ipa(cmu[key],onsets)+'/']
            item['ipa_source']='CMUdict ARPABET-to-IPA conversion'
        else:item['ipa_source']='Vietnamese Wiktionary'
        if not item['ipa_candidates']:excluded['no_attested_ipa']+=1;continue
        if key not in existing and item['frequency']:
            candidates.append(item)
    candidates.sort(key=lambda item:item['frequency']['rank'])
    needed=5000-len(existing)
    assert needed>0 and len(candidates)>=needed,(needed,len(candidates))
    selected=candidates[:needed]
    new_words=[]
    for number,item in enumerate(selected,1):
        # Keep up to two ordinary senses per POS, up to six in total; source order retained.
        senses=[];by_pos=Counter()
        for sense in item['senses']:
            if by_pos[sense['part_of_speech']]>=2:continue
            by_pos[sense['part_of_speech']]+=1
            senses.append(sense)
            if len(senses)>=6:break
        original=authored_words.get(item['lookup_key'])
        examples=[]
        if original:
            original_pos={'number':'numeral'}.get(original['part_of_speech'],original['part_of_speech'])
            preferred={'part_of_speech':original_pos,'meaning_vi':original['meaning_vi']}
            senses.insert(0,preferred)
            examples=[{'sentence_en':original['sentence_en'],'sentence_vi':original['sentence_vi']}]
        parts=list(dict.fromkeys(s['part_of_speech'] for s in senses))
        combined='/'.join(parts)
        if len(combined)>30:combined='/'.join(LABEL[p] for p in parts)
        assert len(combined)<=30
        meaning_rows=[];seen=set()
        for s in senses:
            dedup=(s['part_of_speech'],sense_key(s['meaning_vi']))
            if dedup in seen:continue
            seen.add(dedup)
            meaning_rows.append({'meaning_vi':f"({LABEL[s['part_of_speech']]}) {s['meaning_vi']}"})
        new_words.append({
            'word':item['word'],'lookup_key':item['lookup_key'],'ipa':item['ipa_candidates'][0],
            'part_of_speech':combined,'meanings':meaning_rows,'examples':examples,
            'ipa_source':item['ipa_source'],
            'meaning_source':item.get('meaning_source','Vietnamese Wiktionary; LensLearn primary sense when available'),
            'source_url':item['source_url'],'license':item['license'],'frequency_rank':item['frequency']['rank'],
            'frequency_count':item['frequency']['count'],
            'batch':(number-1)//500+1,
        })
    # Existing user-authored/PDF content remains authoritative. Only fill truly empty IPA/meaning.
    backfill=[]
    meanings_by_id={}
    for meaning in previous['tables']['vocabulary_meanings']:
        if norm(meaning['meaning_vi']):meanings_by_id.setdefault(meaning['vocabulary_id'],[]).append(meaning['meaning_vi'])
    for key,old in existing.items():
        source=index.get(key)
        if not source or not source['senses']:continue
        ipa=source['ipa_candidates'][0] if source['ipa_candidates'] else None
        entry={'word':old['word'],'lookup_key':key,'ipa':ipa,'meanings':[],
               'source_url':source['source_url'],'license':source['license'],
               'ipa_source':source.get('ipa_source','Vietnamese Wiktionary'),'examples':[]}
        if old['vocabulary_id'] not in meanings_by_id:
            sense=source['senses'][0]
            entry['meanings']=[{'meaning_vi':f"({LABEL[sense['part_of_speech']]}) {sense['meaning_vi']}"}]
        original=authored_words.get(key)
        if original:entry['examples']=[{'sentence_en':original['sentence_en'],'sentence_vi':original['sentence_vi']}]
        if (not norm(old['ipa']) and ipa) or entry['meanings'] or entry['examples']:backfill.append(entry)
    result={
        'target_word_count':5000,'existing_word_count':len(existing),'new_word_count':len(new_words),
        'prepared_on':'2026-12-09','new_words':new_words,'backfill':backfill,
        'selection_policy':'Select dictionary headwords, ordered by OpenSubtitles 2018 frequency; require Vietnamese sense, recognized POS, and source IPA; exclude proper names, inflections, noisy references and marked obsolete/vulgar register. Editorial starter selection, not an official CEFR list.',
        'source_license':'CC-BY-SA-4.0','examples_policy':'Only previously authored LensLearn examples; dictionary quotations are not imported.',
    }
    assert len({w['lookup_key'] for w in new_words})==needed
    assert not set(w['lookup_key'] for w in new_words)&set(existing)
    (ROOT/'selected_words.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    (ROOT/'sources/selected_source_entries.json').write_text(json.dumps({w['lookup_key']:index[w['lookup_key']] for w in new_words},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    audit={
        'source_english_entries':entry_count,'eligible_new_candidates':len(candidates),
        'new_word_count':needed,'existing_word_count':len(existing),'target':5000,
        'frequency_rank_min':selected[0]['frequency']['rank'],'frequency_rank_max':selected[-1]['frequency']['rank'],
        'all_new_have_ipa':all(w['ipa'] for w in new_words),
        'all_new_have_meanings':all(w['meanings'] for w in new_words),
        'new_meanings':sum(len(w['meanings']) for w in new_words),'existing_words_to_backfill':len(backfill),
        'pronunciation_sources':dict(Counter(w['ipa_source'] for w in new_words)),
        'original_bilingual_examples':sum(len(w['examples']) for w in new_words),
        'existing_bilingual_examples_available':sum(len(w['examples']) for w in backfill),
        'exclusion_counts':dict(excluded),'new_primary_pos':dict(Counter(w['part_of_speech'].split('/')[0] for w in new_words)),
        'batches':dict(Counter(w['batch'] for w in new_words)),
        'selected_data_sha256':hashlib.sha256((ROOT/'selected_words.json').read_bytes()).hexdigest(),
    }
    (ROOT/'selection_audit.json').write_text(json.dumps(audit,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(audit,ensure_ascii=True,indent=2))
    print('FIRST',json.dumps(new_words[:12],ensure_ascii=True))
    print('LAST',json.dumps(new_words[-12:],ensure_ascii=True))


if __name__=='__main__':main()
