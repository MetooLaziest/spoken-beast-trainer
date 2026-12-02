"""Build the English course from the pinned MIT ECDICT CSV and the shipped Vosk lexicon."""
import argparse
import csv
import json
import re
from pathlib import Path
from vosk import Model, SetLogLevel

ROOT = Path(__file__).resolve().parents[1]
SEED = "tree leaf forest river water stone bridge cloud wind grass apple bread milk rice egg fish soup salt fruit cheese door room house window chair table floor wall bed light hand foot head hair face eye ear nose mouth leg".split()
OVERRIDES = {
    **dict(zip(SEED, "树木 树叶 森林 河流 水 石头 桥 云 风 草 苹果 面包 牛奶 米饭 鸡蛋 鱼 汤 食盐 水果 奶酪 门 房间 房屋 窗户 椅子 桌子 地板 墙 床 光线 手 脚 头部 头发 脸 眼睛 耳朵 鼻子 嘴 腿".split())),
    "the":"特指已知事物的定冠词","a":"用于辅音音素前的不定冠词","an":"用于元音音素前的不定冠词",
    "be":"是；处于某种状态（动词原形）","to":"向；到","of":"……的；属于","in":"在……里面","by":"在……旁边；通过",
    "will":"将会（表示将来）","would":"将会（用于假设）","can":"能够；可以","could":"能够（表示过去的能力）",
    "do":"做；干","that":"那个","as":"如同；作为","it":"它","on":"在……上面","we":"我们（主格）","at":"在某地或某时",
    "or":"或者","and":"和；以及","for":"为了；给","have":"拥有","with":"和……一起","which":"哪一个","still":"仍然；依旧",
    "i":"我（主格）","me":"我（宾格）","us":"我们（宾格）","you":"你；你们","they":"他们（主格）","them":"他们（宾格）",
    "he":"他（主格）","she":"她（主格）","him":"他（宾格）","her":"她（宾格）；她的","there":"那里","their":"他们的",
    "this":"这个","what":"什么","all":"全部；所有","get":"得到；获得","make":"制作；使得","go":"去；走",
    "one":"数字一","say":"说；讲","well":"好地；令人满意地","so":"因此；这么","up":"向上","out":"向外；在外面",
    "like":"喜欢；像","time":"时间；次数","people":"人们；人民","know":"知道；了解","take":"拿；带走","over":"在……上方；越过",
    "work":"工作；劳动","just":"刚刚；仅仅","than":"比（用于比较）","back":"背部；向后","only":"仅仅；唯一的",
    "look":"看；注视","use":"使用","right":"右边；正确的","left":"左边","most":"最多；大多数","even":"甚至",
    "mean":"意思是；意味着","may":"可能；可以","must":"必须","off":"离开；断开","but":"但是","not":"不；没有",
    "sun":"太阳","book":"书；书籍","last":"最后的；持续","second":"第二；秒","present":"礼物；现在的","too":"也；过于",
}
POS = dict(n="名词",a="形容词",adj="形容词",adv="副词",v="动词",vt="动词",vi="动词",pron="代词",prep="介词",conj="连词",num="数词",art="冠词",aux="助动词",interj="感叹词")

def rank(row):
    word=row["word"]
    if word in SEED:
        return (0,SEED.index(word),word)
    freq=int(row['frq'] or 0) or int(row['bnc'] or 0) or 1000000
    return (1 if row['oxford']=='1' else 2,freq,word)

def gloss(row):
    if row['word'] in OVERRIDES:
        return OVERRIDES[row['word']]
    for line in row['translation'].split(r'\n'):
        m=re.match(r'([a-z]+)\.\s*(.+)',line)
        if not m or m[1] not in POS:
            continue
        senses=[s.strip().replace('...', '……') for s in re.split('[,，;；]',m[2])[:2]]
        if all(re.search('[一-龥]',s) and not re.search('[A-Za-z<>\\[\\]]',s) for s in senses):
            return POS[m[1]]+' · '+'；'.join(dict.fromkeys(senses))
    return None

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('csv');parser.add_argument('model')
    args=parser.parse_args()
    SetLogLevel(-1);model=Model(args.model)
    with open(args.csv,encoding='utf-8-sig') as src:
        rows=[r for r in csv.DictReader(src) if re.fullmatch('[a-z]{1,20}',r['word']) and (r['word'] in SEED or int(r['frq'] or 0)>0)]
    result=[];seen=set();clues=set()
    for row in sorted(rows,key=rank):
        word=row['word'];hint=gloss(row)
        if not hint or hint in clues or word in seen or model.vosk_model_find_word(word)<0:continue
        result.append([word,hint]);seen.add(word);clues.add(hint)
        if len(result)==3000:break
    # These isolated words repeatedly collided with homophones or short distractors
    # in the shipped model. Keep their positions stable with distinct field vocabulary.
    replacements={'of':('rainbow','彩虹'),'red':('pebble','小卵石'),'weather':('acorn','橡子'),'rid':('lantern','提灯')}
    result=[list(replacements.get(w,(w,h))) for w,h in result]
    assert len(set(w for w,_ in result))==len(result)==3000
    assert all(model.vosk_model_find_word(w)>=0 for w,_ in result)
    (ROOT/'web/words.json').write_text(json.dumps(result,ensure_ascii=False,indent=None,separators=(',',':')).replace('],[','],\n[')+'\n')
