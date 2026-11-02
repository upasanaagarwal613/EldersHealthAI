"""
Bilingual (Hindi / English) Clinical Speech & NLP Entity Extractor
Extracts Geriatric Demographics, 6 Katz ADL Domains, Pain Profile, Comorbidities, and Medication Count.
Also detects missing clinical fields and formulates voice assistant prompts in Hindi and English.
"""

import re
import os

CORE_CLINICAL_FIELDS = [
    "age", "gender", "weight", "height", "diseases",
    "eating", "toileting", "bathing", "dressing", "moving", "walking",
    "pain", "medications", "mood", "hearing"
]

def extract_clinical_entities_from_text(text: str, lang_hint: str = "auto", prior_state: dict = None) -> dict:
    t = (text or "").strip()
    DEV_TO_ARABIC = str.maketrans('०१२३४५६७८९', '0123456789')
    low = t.lower().translate(DEV_TO_ARABIC)

    extracted = {}
    missing_fields = []

    # 1. Age Extraction (Devanagari, Roman Hindi, English & Number words)
    # Matches: "मेरी उम्र 70 साल है", "मेरी उम्र 70 है", "उम्र 70", "आयु 70", "70 साल", "70 वर्ष", "meri umar 70 saal h", "age 70"
    age_patterns = [
        r'(?:age\s*(?:is|:)?|umar|umer|meri umar|meri aayu|my age is|i am|i\'m|main|मेरी उम्र|उम्र|आयु|मेरी आयु)\s*(?:hai|h|is|:|है)?\s*(\d{2,3})',
        r'(\d{2,3})\s*(?:saal|saal\s*h|saal\s*hai|years? old|years?|varsh|baras|साल|वर्ष|बरस|वर्षीय)',
        r'(?:मेरी|main|i am|i\'m)?\s*(\d{2,3})\s*(?:saal|साल|years?|varsh|वर्ष)\s*(?:ka|ki|ke|hu|hun|hoon|hai|h|है|हूँ)?'
    ]
    for pat in age_patterns:
        m = re.search(pat, low)
        if m:
            try:
                v = int(m.group(1))
                if 60 <= v <= 120:
                    extracted['age'] = v
                    break
            except (ValueError, TypeError):
                pass

    if 'age' not in extracted:
        HINDI_NUMBER_WORDS = {
            'साठ': 60, 'पैंसठ': 65,
            'सत्तर': 70, 'बहत्तर': 72, 'चौहत्तर': 74, 'पचहत्तर': 75, 'अस्सी': 80, 'पचासी': 85,
            'नब्बे': 90, 'पंचानवे': 95, 'सौ': 100,
            'saath': 60, 'painsath': 65, 'sattar': 70, 'bahattar': 72, 'chauhattar': 74,
            'panchattar': 75, 'assi': 80, 'pachasi': 85, 'nabbe': 90
        }
        for word, num in HINDI_NUMBER_WORDS.items():
            if re.search(rf'(?:umar|उम्र|आयु|age)?\s*{word}\s*(?:saal|साल|varsh|वर्ष|years?)?', low):
                if any(cue in low for cue in ['umar', 'उम्र', 'आयु', 'age', 'saal', 'साल', 'वर्ष', 'varsh', 'years']) or num >= 60:
                    extracted['age'] = num
                    break

    # 2. Gender (Devanagari, Roman Hindi, English)
    if any(w in low for w in ["mahila", "महिला", "aurat", "औरत", "female", "femail", "stree", "स्त्री", "dadi", "दादी", "nani", "नानी", "woman", "ladki", "लड़की", "mataji", "माताजी", "aunty", "lady"]) or re.search(r'\b(?:she|her|female)\b', low):
        extracted['gender'] = 'F'
    elif any(w in low for w in ["purush", "पुरुष", "aadmi", "आदमी", "male", "dada", "दादा", "nana", "नाना", "ladka", "लड़का", "pitaji", "पिताजी", "uncle", "gentleman"]) or re.search(r'\b(?:he|him|his|man|male)\b', low):
        extracted['gender'] = 'M'

    # 3. Weight & Height (Devanagari + Roman with standard lower limits: Weight >= 35kg, Height >= 120cm)
    wt_match = re.search(r'(\d{2,3}(?:\.\d+)?)\s*(?:kg|kilo|kilogram|weight|किलो|किग्रा|किलोग्राम|वजन)', low)
    if not wt_match:
        wt_match = re.search(r'(?:wazan|weight|वजन)\s*(?:is|hai|h|=|:)?\s*(\d{2,3}(?:\.\d+)?)\s*(?:kg|kilo|kilogram|किलो)?', low)
    if wt_match:
        try:
            w_val = float(wt_match.group(1))
            if 35 <= w_val <= 180:
                extracted['weight_kg'] = round(w_val, 1)
        except ValueError:
            pass

    ht_match = re.search(r'(\d{2,3})\s*(?:cm|centimeter|centimetre|height|सेमी|सेंटीमीटर|सेंटीमीटर्स|लंबाई)', low)
    if not ht_match:
        ht_match = re.search(r'(?:lambai|height|कद|लंबाई)\s*(?:is|hai|h|=|:)?\s*(\d{2,3})\s*(?:cm|centimeter|सेमी)?', low)
    if ht_match:
        try:
            h_val = float(ht_match.group(1))
            if 120 <= h_val <= 220:
                extracted['height_cm'] = round(h_val, 1)
        except ValueError:
            pass

    # 4. Katz ADL 6 Domains (0: Fully Dependent, 1: Partially Dependent, 2: Independent)
    # Eating (Khana khana)
    eat_indep_phrases = [
        "khud naha sakta khud kha sakta", "khud kha sakta", "khud kha sakti", "khud khata", "khud khati",
        "khud kha leta", "khud kha leti", "khud kha", "apne aap kha", "apne aap khana",
        "khana khud", "khana kha leta", "khana kha sakti", "khana kha sakta", "khud se kha",
        "kha sakta hu", "kha sakti hu", "kha leta hu", "khata hu", "khati hu",
        "apne haath se khata", "apne hath se khata", "apne haath se kha", "apne hath se kha",
        "eat independently", "feed myself", "eat by myself", "eat on my own", "i can eat myself",
        "i can eat", "without help eating", "khana khane me koi takleef nahi", "khana khane me koi dikkat nahi",
        "खुद खा", "खुद खाता", "खुद खाती", "खुद खा सकता", "खुद खा सकती", "अपने आप खा", "खाना खुद", "खाना खा लेता", "खाना खा सकता", "हाथ से खा"
    ]
    eat_assist_phrases = [
        "khana khilane", "khana me madad", "khana khane mein madad", "khana khane me madad", "khana khane me sahara",
        "need help eating", "assist eating", "assisted feeding", "khana koi khilata",
        "khilane me sahara", "help me eat", "help with meals", "thodi madad chahiye khana",
        "खाने में मदद", "खाना खिलाने में सहारा", "मदद चाहिए खाने", "खाना खिलाना पड़ता"
    ]
    eat_dep_phrases = [
        "khana bilkul nahi", "cannot eat", "fully dependent eating", "tube feed",
        "feed assist", "khud nahi kha pata", "unable to eat", "khud nahi kha",
        "खाना बिल्कुल नहीं", "खुद नहीं खा पाता", "नली से खाना"
    ]

    eat_cross_boundary = r"(?:(?!\b(?:naha|nahana|nahane|kapde|pehan|pehanna|toilet|latrine|shauchalaya|uth|uthne|utne|baith|chal|chalne)\b)[^.,;?!])"
    eat_indep_detected = any(w in low for w in eat_indep_phrases) or re.search(r'\b(?:khud|apne\s+aap|खुद|अपने\s+आप)\s+(?:se\s+)?(?:kha|khana|khata|khati|खा|खाना|खाता|खाती)\b', low) or re.search(r'\b(?:kha|khana|खा|खाना)\s+(?:sakta|sakti|leta|leti|सकता|सकती|लेता|लेती)\b', low) or re.search(rf"(?:kha|khana|khane|eating|eat){eat_cross_boundary}{{0,25}}(?:koi\s+dikkat\s+nahi|koi\s+pareshani\s+nahi|koi\s+takleef\s+nahi|theek|sahi)", low)
    eat_assist_detected = (
        (any(w in low for w in eat_assist_phrases) and not any(neg in low for neg in ["koi dikkat nahi", "dikkat nahi", "koi pareshani nahi", "koi takleef nahi"])) or
        (re.search(rf"(?:khana|khane|eating|eat|खाना|खाने){eat_cross_boundary}{{0,25}}(?:madad|sahara|help|assistance|khilana|khilane|मदद|सहारा)", low) and not re.search(r'\b(?:koi|kisi|bina)\s+(?:kisi\s+)?(?:bhi\s+)?(?:dikkat|takleef|taklif|pareshani|problem)\b|\b(?:dikkat|takleef|taklif|pareshani|problem)\s+(?:nahi|nhi|na|mat|no|not)\b', low))
    )

    if any(w in low for w in eat_dep_phrases):
        extracted['eating'] = 0
    elif eat_indep_detected and not eat_assist_detected:
        extracted['eating'] = 2
    elif eat_assist_detected and not eat_indep_detected:
        extracted['eating'] = 1
    elif eat_indep_detected:
        extracted['eating'] = 2
    elif eat_assist_detected:
        extracted['eating'] = 1

    # Bathing (Nahana)
    bathe_indep_phrases = [
        "khud nahata", "khud nahati", "khud naha sakta", "khud naha sakti", "khud naha leta", "khud naha leti",
        "khud naha", "apne aap naha", "nahana khud", "naha leta hu", "naha sakta hu", "nahata hu", "nahati hu",
        "bathe myself", "bathe independently", "independent bathing", "i can bathe myself", "i can bathe",
        "without help bathing", "bathe on my own", "bathe by myself", "nahane me koi dikkat nahi",
        "खुद नहा", "खुद नहाता", "खुद नहाती", "खुद नहा सकता", "खुद नहा सकती", "अपने आप नहा", "नहाना खुद", "नहा लेता हूँ", "नहा सकता हूँ", "नहा लेता", "नहा सकता"
    ]
    bathe_assist_phrases = [
        "nahane me madad", "nahane mein madad", "nahana sahara", "need help bathing", "bath assist",
        "sponge bath", "nahane ke liye sahara", "help me bathe", "help with bathing", "nahane me dikkat", "nahane me takleef",
        "नहाने में मदद", "नहाने में सहारा", "नहलाने में मदद", "सहारा चाहिए नहाने"
    ]
    bathe_dep_phrases = [
        "nahana bilkul nahi", "bed bath", "cannot bathe", "fully dependent bath", "khud naha nahi pata", "khud nahi naha",
        "नहाना बिल्कुल नहीं", "खुद नहीं नहा पाता", "बिस्तर पर स्पंज"
    ]

    bathe_cross_boundary = r"(?:(?!\b(?:kha|khana|khane|kapde|pehan|pehanna|toilet|latrine|shauchalaya|uth|uthne|utne|baith|chal|chalne)\b)[^.,;?!])"
    bathe_indep_detected = any(w in low for w in bathe_indep_phrases) or re.search(r'\b(?:khud|apne\s+aap|खुद|अपने\s+आप)\s+(?:se\s+)?(?:naha|nahana|nahata|nahati|नहा|नहाना|नहाता|नहाती)\b', low) or re.search(r'\b(?:naha|nahana|नहा|नहाना)\s+(?:sakta|sakti|leta|leti|सकता|सकती|लेता|लेती)\b', low) or re.search(rf"(?:naha|nahana|nahane|bathing|bathe){bathe_cross_boundary}{{0,25}}(?:koi\s+dikkat\s+nahi|koi\s+pareshani\s+nahi|koi\s+takleef\s+nahi|theek|sahi)", low)
    bathe_assist_detected = (
        (any(w in low for w in bathe_assist_phrases) and not any(neg in low for neg in ["koi dikkat nahi", "dikkat nahi", "koi pareshani nahi", "koi takleef nahi"])) or
        (re.search(rf"(?:nahane|naha|bathing|bathe|नहाने|नहा|नहाना){bathe_cross_boundary}{{0,25}}(?:madad|sahara|help|assistance|मदद|सहारा)", low) and not re.search(r'\b(?:koi|kisi|bina)\s+(?:kisi\s+)?(?:bhi\s+)?(?:dikkat|takleef|taklif|pareshani|problem)\b|\b(?:dikkat|takleef|taklif|pareshani|problem)\s+(?:nahi|nhi|na|mat|no|not)\b', low))
    )

    if any(w in low for w in bathe_dep_phrases):
        extracted['bathing'] = 0
    elif bathe_indep_detected and not bathe_assist_detected:
        extracted['bathing'] = 2
    elif bathe_assist_detected and not bathe_indep_detected:
        extracted['bathing'] = 1
    elif bathe_indep_detected:
        extracted['bathing'] = 2
    elif bathe_assist_detected:
        extracted['bathing'] = 1

    # Dressing (Kapde pehanna)
    dress_indep_phrases = [
        "kapde khud", "dress myself", "dress independently", "apne aap kapde", "khud kapde pehan", "khud kapde pahan",
        "kapde pehan leta", "kapde pehan sakta", "kapde pahan sakta", "khud kapde", "khud pehan leta", "khud pehan sakta",
        "pehan leta hu", "pehan sakta hu", "dress on my own", "dress by myself", "i can dress myself", "kapde me koi dikkat nahi",
        "खुद कपड़े", "कपड़े खुद", "कपड़े पहन लेता", "कपड़े पहन सकता", "खुद पहन लेता", "अपने आप कपड़े", "कपड़े पहन"
    ]
    dress_assist_phrases = [
        "kapde pehanne me madad", "kapde pehanne mein madad", "kapde pehanne me sahara", "kapde pehanne mein sahara",
        "kapde me madad", "kapde mein madad", "kapde me sahara", "kapde sahara", "need help dressing", "dressing assist",
        "kapde pehnane me madad", "kapde pehanne me dikkat", "kapde pehanne me takleef", "pehanne me sahara", "pehanne me madad",
        "कपड़े पहनने में मदद", "कपड़े में सहारा", "कपड़े पहनने में सहारा", "कपड़े में मदद", "कपड़े पहनने में दिक्कत", "कपड़े पहनने में तकलीफ", "मदद लगती है कपड़े"
    ]
    dress_dep_phrases = [
        "kapde nahi pehan", "cannot dress", "fully dependent dressing", "khud kapde nahi pehan", "khud nahi pehan",
        "कपड़े नहीं पहन पाता", "कपड़े बिल्कुल नहीं"
    ]

    dress_cross_boundary = r"(?:(?!\b(?:kha|khana|khane|naha|nahane|toilet|latrine|shauchalaya|uth|uthne|utne|baith|chal|chalne)\b)[^.,;?!])"
    dress_indep_detected = any(w in low for w in dress_indep_phrases) or re.search(r'\b(?:khud|apne\s+aap|खुद|अपने\s+आप)\s+(?:se\s+)?(?:kapde|pehan|pahan|कपड़े|पहन)\b', low) or re.search(r'\b(?:kapde|pehan|कपड़े|पहन)\s+(?:sakta|sakti|leta|leti|सकता|सकती|लेता|लेती)\b', low) or re.search(rf"(?:kapde|pehan|pehanne|pahan|pahanne){dress_cross_boundary}{{0,25}}(?:koi\s+dikkat\s+nahi|koi\s+pareshani\s+nahi|koi\s+takleef\s+nahi|theek|sahi)", low)
    dress_assist_detected = (
        (any(w in low for w in dress_assist_phrases) and not any(neg in low for neg in ["koi dikkat nahi", "dikkat nahi", "koi pareshani nahi", "koi takleef nahi"])) or
        (re.search(rf"(?:kapde|pehan|pehanne|pahan|pahanne|dressing|dress|कपड़े|पहन){dress_cross_boundary}{{0,25}}(?:madad|sahara|dikkat|takleef|help|assistance|मदद|सहारा|दिक्कत|तकलीफ)", low) and not re.search(r'\b(?:koi|kisi|bina)\s+(?:kisi\s+)?(?:bhi\s+)?(?:dikkat|takleef|taklif|pareshani|problem)\b|\b(?:dikkat|takleef|taklif|pareshani|problem)\s+(?:nahi|nhi|na|mat|no|not)\b', low))
    )

    if any(w in low for w in dress_dep_phrases):
        extracted['dressing'] = 0
    elif dress_indep_detected and not dress_assist_detected:
        extracted['dressing'] = 2
    elif dress_assist_detected and not dress_indep_detected:
        extracted['dressing'] = 1
    elif dress_indep_detected:
        extracted['dressing'] = 2
    elif dress_assist_detected:
        extracted['dressing'] = 1

    # Toileting (Shauchalaya / Toilet jana)
    toilet_indep_phrases = [
        "toilet khud", "latrine khud", "toilet independently", "shauchalaya khud", "bathroom khud jata", "bathroom khud",
        "toilet apne aap", "toilet chala jata", "toilet ja sakta", "use toilet independently", "use the toilet alone",
        "toilet by myself", "i can use toilet", "i go to toilet myself", "toilet me koi dikkat nahi",
        "toilet jane me koi dikkat", "toilet jane me koi takleef", "toilet jane me koi pareshani", "bathroom jane me koi dikkat",
        "टॉयलेट खुद", "शौचालय खुद", "बाथरूम खुद", "टॉयलेट जा सकता", "खुद टॉयलेट", "शौच खुद"
    ]
    toilet_assist_phrases = [
        "toilet me madad", "toilet mein madad", "toilet me sahara", "toilet mein sahara", "toilet jane me madad",
        "toilet jane me sahara", "toilet jane me dikkat", "toilet jane me takleef", "bathroom jane me madad",
        "bathroom jane me sahara", "bathroom jane me dikkat", "bathroom me sahara", "shauchalaya me sahara",
        "shauchalaya me madad", "need help toilet", "toilet assist", "bathroom jane me sahara", "toilet ke liye sahara",
        "टॉयलेट में मदद", "शौचालय में सहारा", "बाथरूम जाने में मदद", "टॉयलेट सहारा", "टॉयलेट जाने में सहारा", "टॉयलेट जाने में मदद", "टॉयलेट जाने में दिक्कत"
    ]
    toilet_dep_phrases = [
        "diaper", "bed pan", "cannot toilet", "fully dependent toilet", "incontinent", "latrine bistar", "toilet nahi ja sakta",
        "डायपर", "बेडपैन", "बिस्तर पर पेशाब", "टॉयलेट नहीं जा पाता"
    ]

    toilet_cross_boundary = r"(?:(?!\b(?:kha|khana|khane|naha|nahane|kapde|pehan|uth|uthne|utne|baith|chal|chalne)\b)[^.,;?!])"
    toilet_indep_detected = any(w in low for w in toilet_indep_phrases) or re.search(r'\b(?:toilet|latrine|shauchalaya|bathroom|टॉयलेट|शौचालय|बाथरूम)\s+(?:khud|apne\s+aap|chala\s+jata|ja\s+sakta|खुद|जा\s+सकता)\b', low) or re.search(r'\b(?:khud|apne\s+aap|खुद|अपने\s+आप)\s+(?:toilet|latrine|shauchalaya|bathroom|टॉयलेट|शौचालय|बाथरूम)\b', low) or re.search(rf"(?:toilet|shauchalaya|latrine|bathroom|टॉयलेट|शौचालय|बाथरूम){toilet_cross_boundary}{{0,25}}(?:khud|apne\s+aap|chala\s+jata|ja\s+sakta|koi\s+dikkat\s+nahi|koi\s+pareshani\s+nahi|koi\s+takleef\s+nahi|theek|sahi|खुद|जा\s+सकता)", low)
    toilet_assist_detected = (
        (any(w in low for w in toilet_assist_phrases) and not any(neg in low for neg in ["koi dikkat nahi", "dikkat nahi", "koi pareshani nahi", "koi takleef nahi"])) or
        (re.search(rf"(?:toilet|shauchalaya|latrine|bathroom|टॉयलेट|शौचालय|बाथरूम){toilet_cross_boundary}{{0,25}}(?:madad|sahara|dikkat|takleef|help|assistance|मदद|सहारा|दिक्कत|तकलीफ)", low) and not re.search(r'\b(?:koi|kisi|bina)\s+(?:kisi\s+)?(?:bhi\s+)?(?:dikkat|takleef|taklif|pareshani|problem)\b|\b(?:dikkat|takleef|taklif|pareshani|problem)\s+(?:nahi|nhi|na|mat|no|not)\b', low))
    )

    if any(w in low for w in toilet_dep_phrases):
        extracted['toileting'] = 0
    elif toilet_indep_detected and not toilet_assist_detected:
        extracted['toileting'] = 2
    elif toilet_assist_detected and not toilet_indep_detected:
        extracted['toileting'] = 1
    elif toilet_indep_detected:
        extracted['toileting'] = 2
    elif toilet_assist_detected:
        extracted['toileting'] = 1

    # Moving / Transferring (Bistar ya kursi se uthna / uthna-baithna)
    move_indep_phrases = [
        "bistar se khud", "khud uth jata", "khud uth sakta", "khud uth sakti", "transfer independently", "get up independently",
        "kursi se khud", "apne aap uth", "uth baith leta", "uth baith sakta", "uth baith leti", "uth baith sakti",
        "get up by myself", "stand up by myself", "transfer by myself", "i can get up", "khud uthta", "khud uthti",
        "khud khada ho jata", "khud uth baith", "apne aap uth baith", "bina sahare uth", "bina kisi sahare uth",
        "uthne me koi dikkat nahi", "uthne mein koi dikkat nahi", "utne baithne me koi dikkat nahi", "uthne baithne me koi dikkat nahi",
        "uthne baithne mein koi dikkat nahi", "uthne me koi takleef nahi", "uth baith leta hu", "uth jata hu", "uth leta hu",
        "uth sakta hu", "bina sahare uth jata", "khud uth sakta hu", "khud uth baith sakta hu", "uthna baithna khud", "uthna khud",
        "bed se khud", "bed se khud uth", "bed se khud ut", "bed se khud uth sakti", "bed se khud ut sakti",
        "bed se khud uth sakta", "bed se khud ut sakta", "bistar se khud ut sakti", "bistar se khud ut sakta",
        "palang se khud", "chaarpai se khud", "charpai se khud",
        "khud ut sakti", "khud ut sakta", "khud ut sakti hu", "khud ut sakta hu",
        "khud ut jata", "khud ut jati", "khud ut jata hu", "khud ut jati hu",
        "khud ut leta", "khud ut leti", "khud ut leta hu", "khud ut leti hu",
        "khud ut baith", "apne aap ut baith", "ut baith leta", "ut baith leti",
        "ut sakta hu", "ut sakti hu", "ut jata hu", "ut jati hu", "ut leta hu", "ut leti hu",
        "bed se uth sakta", "bed se uth sakti", "bed se ut sakta", "bed se ut sakti",
        "bistar se uth sakta", "bistar se uth sakti", "bistar se ut sakta", "bistar se ut sakti",
        "kursi se uth sakta", "kursi se uth sakti", "kursi se ut sakta", "kursi se ut sakti",
        "bina sahare ut sakti", "bina sahare ut sakta", "bina sahare uth sakti",
        "utna baithna khud", "utna khud", "utne me koi dikkat nahi", "utne mein koi dikkat nahi",
        "utne me koi takleef nahi", "utne me koi pareshani nahi",
        "m bed se khud", "mai bed se khud", "main bed se khud",
        "m bistar se khud", "mai bistar se khud", "main bistar se khud",
        "खुद उठ", "खुद बैठ", "बिस्तर से खुद उठ", "कुर्सी से खुद उठ", "उठ बैठ लेता", "उठ जाता हूँ", "खुद उठ बैठ सकता",
        "खुद उठ बैठ लेता", "उठने में कोई दिक्कत नहीं", "उठने में कोई परेशानी नहीं", "बिना सहारे उठ", "उठ सकता हूँ", "उठ लेता हूँ"
    ]
    move_assist_phrases = [
        "uthne me madad", "uthne mein madad", "uthne me sahara", "uthne mein sahara", "need help getting up", "transfer assist",
        "uthne baithne me sahara", "uthne baithne mein sahara", "uthne baithne me madad", "uthne baithne mein madad",
        "utne baithne me sahara", "utne baithne me madad", "utne me sahara", "utne me madad", "uthne baithne me dikkat",
        "uthne baithne mein dikkat", "uthne me dikkat", "uthne mein dikkat", "utne me dikkat", "utne baithne me dikkat",
        "uthne baithne me takleef", "uthne me takleef", "utne me takleef", "uthne me sahara chahiye", "uthne me madad chahiye",
        "uthne baithne me sahara chahiye", "uthne baithne me madad chahiye", "bistar se uthne me sahara", "bistar se uthne me madad",
        "kursi se uthne me sahara", "kursi se uthne me madad", "bed se uthne me sahara", "bed se uthne me madad",
        "उठने में सहारा", "उठने में मदद", "बैठने में मदद", "पकड़ कर उठाना", "उठने बैठने में मदद", "उठने बैठने में सहारा",
        "उठने बैठने में दिक्कत", "उठने में दिक्कत", "उठने में परेशानी", "उठने में तकलीफ", "उठने बैठने में तकलीफ", "बिस्तर से उठने में सहारा", "सहारा चाहिए उठने"
    ]
    move_dep_phrases = [
        "uth nahi pata", "uth nahi sakti", "uth nahi sakta", "utne nahi pata", "bedridden", "cannot transfer", "cannot stand",
        "bistar se uth nahi sakta", "bistar se uth nahi pata", "bed se nahi uth sakta", "bed se uth nahi pata", "bilkul nahi uth pata",
        "uthna bilkul band", "bistar par hi rehta", "uth nahi paate", "uth nahi pate",
        "बिल्कुल उठ नहीं पाता", "उठ नहीं पाता", "उठ नहीं सकता", "बिस्तर पर पड़ा", "बिस्तर से उठ नहीं पाता", "बिस्तर से नहीं उठ सकता"
    ]

    move_cross_boundary = r"(?:(?!\b(?:kha|khana|naha|nahane|kapde|toilet|chal|chalne)\b)[^.,;?!])"
    move_indep_detected = (
        any(w in low for w in move_indep_phrases) or
        re.search(rf'\b(?:bed|bistar|kursi|palang)\s+se{move_cross_boundary}*?\b(?:khud|apne\s+aap|bina\s+(?:kisi\s+)?sahare)\b', low) or
        re.search(rf'\b(?:bed|bistar|kursi|palang)\s+se{move_cross_boundary}*?\b(?:khud|apne\s+aap)\b{move_cross_boundary}*?\b(?:uth|ut|utne|uthne|utna|uthna)\b', low) or
        re.search(rf'\b(?:khud|apne\s+aap|bina\s+(?:kisi\s+)?sahare|खुद|अपने\s+आप|बिना\s+सहारे){move_cross_boundary}{{0,25}}\b(?:uth|ut|utne|uthne|utna|uthna|utha|uthe|uthta|uthti|uthte|utheta|uti|baith|baithna|khada|khadi|उठ|बैठ|खड़ा|खड़ी)\b', low) or
        re.search(rf'\b(?:uth|ut|utne|uthne|utna|uthna|baith|उठ|बैठ)\s*(?:baith|baithna)?\s+(?:sakta|sakti|sakte|leta|leti|lete|jate|jata|jati|सकता|सकती|सकते|लेता|लेती|लेते|जाता|जाती|जाते)\b', low) or
        re.search(rf'(?:uthne|utne|uthna|utna|उठने|उठना){move_cross_boundary}{{0,25}}(?:koi\s+dikkat\s+nahi|koi\s+takleef\s+nahi|theek|koi\s+dikkat\s+nhi|koi\s+pareshani\s+nahi|कोई\s+दिक्कत\s+नहीं|कोई\s+तकलीफ\s+नहीं)', low) or
        re.search(rf"(?:uthne|uthna|utne|utna|baithna|baithne|bed|bistar|kursi|उठना|उठने|बैठना){move_cross_boundary}{{0,25}}(?:khud|apne\s+aap|bina\s+sahare|theek|sahi|normal|खुद|अपने\s+आप)", low)
    )
    move_assist_detected = (
        (any(w in low for w in move_assist_phrases) and not any(neg in low for neg in ["koi dikkat nahi", "dikkat nahi", "koi pareshani nahi", "pareshani nahi", "koi takleef nahi", "takleef nahi", "koi dikkat nhi", "dikkat nhi"])) or
        (re.search(rf"(?:uthne|uthna|utne|utna|transferring|transfer|उठने|उठना|उठ){move_cross_boundary}{{0,30}}(?:madad|sahara|dikkat|takleef|taklif|pareshani|help|assistance|सहारा|मदद|दिक्कत|तकलीफ|परेशानी)", low) and not re.search(r'\b(?:koi|kisi|bina)\s+(?:kisi\s+)?(?:bhi\s+)?(?:dikkat|takleef|taklif|pareshani|problem|sahara|madad)\b|\b(?:dikkat|takleef|taklif|pareshani|problem)\s+(?:nahi|nhi|na|mat|no|not)\b', low))
    )

    if any(w in low for w in move_dep_phrases):
        extracted['moving'] = 0
    elif move_assist_detected and not move_indep_detected:
        extracted['moving'] = 1
    elif move_indep_detected and not move_assist_detected:
        extracted['moving'] = 2
    elif move_assist_detected:
        extracted['moving'] = 1
    elif move_indep_detected:
        extracted['moving'] = 2

    # Walking / Mobility (Chalna phirna)
    walk_indep_phrases = [
        "khud chal leta", "khud chal sakta", "khud chal sakti", "apne aap chal", "walk independently", "walk without support",
        "chalne me koi dikkat nahi", "chalne mein koi dikkat nahi", "chalne me koi takleef nahi", "bina sahare chal",
        "bina sahare chal leta", "bina sahare chal sakta", "chalna khud", "chal khud leta", "chal khud", "chalta hu bina sahare",
        "walk by myself", "walk on my own", "i can walk", "chal leta hu", "chal sakta hu", "chalti hu bina sahare",
        "खुद चलता", "खुद चल सकता", "बिना सहारे चलता", "चल फिर लेता", "घूम लेता हूँ", "चलने में कोई दिक्कत नहीं", "चलने में कोई तकलीफ नहीं"
    ]
    walk_assist_phrases = [
        "chalne me sahara lagta", "chalne me sahara chahiye", "chalne me sahara", "chalne mein sahara", "chalne me madad",
        "chalne mein madad", "chalne me dikkat", "chalne mein dikkat", "chalne me takleef", "chalne mein takleef",
        "chalne me pareshani", "chalne mein pareshani", "sahara leke chal", "sahare se chal", "chhadi se", "walker",
        "walk with stick", "need help walking", "walk assist", "stick leke", "chhari se", "laathi se", "lathi se",
        "kamzor tange", "kamjor tange", "chalne me kathinai", "chal nahi pata theek se", "chal nahi pati theek se",
        "वॉकर", "छड़ी", "लाठी", "चलने में सहारा", "चलने में मदद", "पकड़ कर चलना", "चलने में दिक्कत", "चलने में तकलीफ", "चलने में परेशानी", "सहारे से चलना"
    ]
    walk_dep_phrases = [
        "chal nahi sakta", "chal nahi sakti", "chal nahi pata", "wheelchair", "cannot walk", "unable to walk", "chalna bilkul band",
        "बिल्कुल नहीं चल पाता", "व्हीलचेयर", "व्हील चेयर", "चलना बिल्कुल बंद", "चल नहीं सकता", "चल नहीं सकती"
    ]

    walk_cross_boundary = r"(?:(?!\b(?:kha|khana|khane|naha|nahane|kapde|pehan|toilet|uth|uthne|utne|baith)\b)[^.,;?!])"
    walk_indep_detected = any(w in low for w in walk_indep_phrases) or re.search(r'\b(?:khud|apne\s+aap|bina\s+sahare|खुद|अपने\s+आप|बिना\s+सहारे)\s+(?:se\s+)?(?:chal|walk|चल)\b', low) or re.search(r'\b(?:chal|चल)\s+(?:sakta|sakti|leta|leti|सकता|सकती|लेता|लेती)\b', low) or re.search(rf"(?:chal|chalne|chalna|chalta|chalti|walk|walking|चल|चलने|चलता){walk_cross_boundary}{{0,25}}(?:khud|apne\s+aap|bina\s+sahare|theek|sahi|normal|खुद|अपने\s+आप|बिना\s+सहारे)", low)
    walk_assist_detected = (
        (any(w in low for w in walk_assist_phrases) and not any(neg in low for neg in ["koi dikkat nahi", "dikkat nahi", "koi pareshani nahi", "koi takleef nahi", "bina sahare", "sahare ke bina"])) or
        (re.search(rf"(?:chal|chalne|chalna|chalta|chalti|walk|walking|चल|चलने|चलता){walk_cross_boundary}{{0,30}}(?:sahara|madad|dikkat|takleef|pareshani|chhari|chhadi|walker|stick|lathi|laathi|help|assist|support|सहारा|मदद|दिक्कत|तकलीफ|परेशानी|छड़ी|लाठी|वॉकर)", low) and not re.search(r'\b(?:koi|kisi|bina)\s+(?:kisi\s+)?(?:bhi\s+)?(?:dikkat|takleef|taklif|pareshani|problem|sahara)\b|\b(?:dikkat|takleef|taklif|pareshani|problem)\s+(?:nahi|nhi|na|mat|no|not)\b', low))
    )

    if any(w in low for w in walk_dep_phrases):
        extracted['walking'] = 0
    elif walk_indep_detected and not walk_assist_detected:
        extracted['walking'] = 2
    elif walk_assist_detected and not walk_indep_detected:
        extracted['walking'] = 1
    elif walk_indep_detected:
        extracted['walking'] = 2
    elif walk_assist_detected:
        extracted['walking'] = 1

    # Compound & Multi-Activity ADL Extraction (Captures multiple ADLs in compound sentences)
    # E.g.: "needs assistance in bathing and transferring", "nahane aur uthne baithne me madad chahiye", "need help with walking and eating"
    adl_compound_keywords = {
        'bathing': [r'\bbath(?:ing|e)?\b', r'\bnaha(?:na|ne|ta|ti)?\b', r'नहा(?:ना|ने|ता|ती)?'],
        'moving': [r'\btransfer(?:ring)?\b', r'\bgetting up\b', r'\buth(?:ne|na)?(?:\s*baith(?:ne|na)?)?\b', r'\butne(?:\s*baithne)?\b', r'उठ(?:ने|ना|ते)?', r'बैठ(?:ने|ना)?'],
        'walking': [r'\bwalk(?:ing)?\b', r'\bchal(?:na|ne|ta|ti)?\b', r'चल(?:ना|ने|ता|ती)?'],
        'dressing': [r'\bdress(?:ing)?\b', r'\bkapde(?:\s*pehanne)?\b', r'\bpehanne\b', r'कपड़े', r'पहनने'],
        'eating': [r'\beat(?:ing)?\b', r'\bfeed(?:ing)?\b', r'\bkha(?:na|ne|ta|ti)?\b', r'खा(?:ना|ने)?'],
        'toileting': [r'\btoilet(?:ing)?\b', r'\bbathroom\b', r'\bshauchalaya\b', r'\blatrine\b', r'शौचालय', r'टॉयलेट']
    }

    # Compound Forward Assistance: (needs help / assistance / support in/with X and Y)
    fwd_assist_match = re.search(r'(?:need(?:s)?|requir(?:es?)|want(?:s)?)\s+(?:help|assistance|support)\s+(?:with|in|for)\s+([^.,;?!]+)', low)
    if fwd_assist_match:
        fwd_clause = re.split(r'\b(?:lekin|parantu|magar|kintu|but|however|while|though)\b', fwd_assist_match.group(1))[0]
        for domain_name, pats in adl_compound_keywords.items():
            if any(re.search(p, fwd_clause) for p in pats):
                extracted[domain_name] = 1

    # Compound Backward Assistance: (X aur Y me madad / sahara / dikkat / help)
    bwd_assist_match = re.search(r'([^.,;?!]+?)(?:me|mein|mai|में|पर)\s+(?:madad|sahara|dikkat|takleef|help|assistance|मदद|सहारा|तकलीफ|दिक्कत)', low)
    if bwd_assist_match:
        bwd_clause = re.split(r'\b(?:lekin|parantu|magar|kintu|but|however|while|though)\b', bwd_assist_match.group(1))[-1]
        if any(w in bwd_clause for w in ['aur', 'and', ',', 'और']):
            for domain_name, pats in adl_compound_keywords.items():
                if any(re.search(p, bwd_clause) for p in pats):
                    extracted[domain_name] = 1

    # Compound Forward Independence: (independent in X and Y / able to manage X and Y)
    fwd_indep_match = re.search(r'(?:independent\s+in|can\s+do|able\s+to\s+do|manage)\s+([^.,;?!]+?)(?:myself|alone|without help|$)', low)
    if fwd_indep_match:
        fwd_indep_clause = fwd_indep_match.group(1)
        for domain_name, pats in adl_compound_keywords.items():
            if any(re.search(p, fwd_indep_clause) for p in pats):
                if domain_name not in extracted:
                    extracted[domain_name] = 2

    # Compound Backward Independence: (X aur Y khud / apne aap / bina sahare)
    bwd_indep_match = re.search(r'([^.,;?!]+?)(?:khud|apne\s+aap|bina\s+sahare|independently|खुद|अपने\s+आप|बिना\s+सहारे)', low)
    if bwd_indep_match:
        bwd_indep_clause = bwd_indep_match.group(1)
        if any(w in bwd_indep_clause for w in ['aur', 'and', ',', 'और']):
            for domain_name, pats in adl_compound_keywords.items():
                if any(re.search(p, bwd_indep_clause) for p in pats):
                    if domain_name not in extracted:
                        extracted[domain_name] = 2

    # 5. Pain Profile (Devanagari + Roman)
    pain_detected = False
    if any(w in low for w in ["dard", "pain", "peeda", "ache", "chot", "takleef", "दर्द", "पीड़ा", "तकलीफ", "चोट"]):
        if any(w in low for w in ["dard nahi", "no pain", "pain free", "koi dard nahi", "dard bilkul nahi", "kahi dard nahi", "कोई दर्द नहीं", "दर्द नहीं है", "दर्द नहीं", "बिल्कुल दर्द नहीं"]):
            extracted['pain_present'] = 0
            extracted['pain_level'] = 0.0
            extracted['pain_location'] = 'None'
        else:
            pain_detected = True
            extracted['pain_present'] = 1
    elif any(w in low for w in ["no pain", "pain free", "koi dard nahi", "dard nahi", "कोई दर्द नहीं", "दर्द नहीं"]):
        extracted['pain_present'] = 0
        extracted['pain_level'] = 0.0
        extracted['pain_location'] = 'None'

    if pain_detected:
        # Helper for word-boundary safe matching (prevents false matches like 'bahu' in 'bahut')
        def has_pain_kw(keywords):
            for kw in keywords:
                if len(kw) <= 5:
                    if re.search(rf'\b{re.escape(kw)}\b', low):
                        return True
                else:
                    if kw in low:
                        return True
            return False

        # 1. Standard Locations (matching primary standard chips: Knee, Back, Shoulder, Leg)
        if has_pain_kw(["ghutna", "ghutne", "ghutno", "ghutnon", "knee", "knees", "घुटने", "घुटना", "घुटनों"]):
            extracted['pain_location'] = 'Knee'
        elif has_pain_kw(["kamar", "peeth", "back", "reed", "lumbar", "spine", "कमर", "पीठ", "रीढ़"]):
            extracted['pain_location'] = 'Back'
        elif has_pain_kw(["kandha", "kandhe", "shoulder", "shoulders", "कंधा", "कंधे"]):
            extracted['pain_location'] = 'Shoulder'
        elif has_pain_kw(["taang", "tange", "tango", "tangon", "leg", "legs", "thigh", "calf", "टांग", "टांगों"]):
            extracted['pain_location'] = 'Leg'
        else:
            # 2. Expanded / Unlisted Pain Locations: Set pain_location and pain_location_other for auto-selection
            unlisted_pain_mapping = [
                (["full body", "poore sharir", "pure sharir", "poora badan", "pura badan", "body ache", "badan dard", "all over", "poore badan", "badan me dard", "हर अंग में दर्द"], "Full Body"),
                (["gardan", "neck", "cervical", "गर्दन"], "Neck"),
                (["sir me", "sir mein", "sir mai", "sar me", "sar mein", "sar mai", "sir dard", "sar dard", "headache", "head pain", "head me", "head mein", "migraine", "matha", "सिर", "सिरदर्द"], "Head"),
                (["chest", "seena", "seene", "chhati", "chest pain", "छाती", "सीना", "सीने"], "Chest"),
                (["pet", "stomach", "abdomen", "belly", "tummy", "pet dard", "pet me", "पेट", "उदर"], "Stomach"),
                (["haath", "hath", "hand", "hands", "arm", "arms", "bahu", "bazu", "हाथ", "बांह"], "Hands"),
                (["foot", "feet", "pair", "pairo", "pairon", "foot pain", "feet pain", "panja", "panje", "पैर", "पैरों", "पंजा", "पंजों"], "Feet"),
                (["joint", "joints", "jodon", "jodo", "gathiya", "sandhi", "जोड़", "जोड़ों"], "Joints"),
                (["kohni", "elbow", "elbows", "कोहनी"], "Elbow"),
                (["hip", "hips", "kulha", "kulhe", "कूल्हा", "कूल्हे"], "Hip"),
                (["wrist", "kalai", "कलाई"], "Wrist"),
                (["gala", "gale", "throat", "गला", "गले"], "Throat"),
                (["ungli", "ungliyan", "finger", "fingers", "angutha", "thumb", "उंगली", "उंगलियां"], "Finger"),
                (["heel", "edi", "aedi", "addi", "एड़ी"], "Heel"),
                (["ankle", "takhna", "takhne", "टखना", "टखने"], "Ankle"),
                (["kaan", "ear", "ears", "कान"], "Ear"),
                (["aankh", "eye", "eyes", "aankhon", "आंख", "आँख", "आँखों"], "Eye"),
                (["daant", "tooth", "teeth", "toothache", "दांत"], "Tooth"),
                (["jabda", "jaw", "जबड़ा"], "Jaw"),
                (["pasli", "ribs", "rib", "rib cage", "पसली", "पसलियों"], "Ribs"),
                (["collarbone", "clavicle", "hansli", "हंसली"], "Collarbone"),
                (["shin", "pindli", "पिंडली"], "Shin"),
                (["pelvis", "pelvic"], "Pelvis"),
                (["groin"], "Groin"),
                (["forearm"], "Forearm"),
                (["scapula", "shoulder blade"], "Shoulder Blade"),
                (["naak", "nose", "नाक"], "Nose"),
                (["forehead", "माथा"], "Forehead"),
                (["cheek", "gaal", "गाल"], "Cheek"),
                (["chin", "thodi", "ठोड़ी"], "Chin"),
                (["lip", "honth", "होंठ"], "Lip"),
                (["tongue", "jeebh", "जीभ"], "Tongue"),
                (["muscle", "muscles", "manspeshi", "मांसपेशी"], "Muscles")
            ]
            detected_other_loc = None
            for keywords, label in unlisted_pain_mapping:
                matched = False
                for kw in keywords:
                    if len(kw) <= 5:
                        if re.search(rf'\b{re.escape(kw)}\b', low):
                            matched = True
                            break
                    else:
                        if kw in low:
                            matched = True
                            break
                if matched:
                    detected_other_loc = label or kw.title()
                    break

            if not detected_other_loc:
                # Robust dynamic regex patterns for arbitrary unlisted painful areas
                dynamic_patterns = [
                    r'(?:mere|meri|mera|mujhe|my)?\s*([a-z\u0900-\u097F]{3,25})\s+(?:me|mai|mein|par|pe|ke andar)\s+(?:(?:bohot|bahut|tez|halka|thoda|kafi|zyada|bura|severe|mild|extreme|sa|ekdam|achanak|lagatar|bhi)\s+)*(?:dard|pain|takleef|peeda|dukh|dukhna)',
                    r'(?:(?:severe|mild|acute|chronic|sharp|throbbing|dull|slight|constant)\s+)?(?:pain|ache|takleef|dard|peeda)\s+(?:in|at|around|inside|near)\s+(?:the\s+|my\s+)?(?:left\s+|right\s+|lower\s+|upper\s+)?([a-z\u0900-\u097F]{3,25})',
                    r'\b([a-z\u0900-\u097F]{3,25})\s+(?:pain|ache)\b',
                    r'(?:dard|takleef|pain)\s+(?:hai|h)?\s*(?:mere|meri|mera|my)?\s*([a-z\u0900-\u097F]{3,25})\s+(?:me|mai|mein)'
                ]
                stopwords_pain = {
                    "bohot", "bahut", "tez", "halka", "thoda", "roz", "kabhi", "hamesha", "aaj", "kal", "severe", "mild", "acute", "chronic",
                    "mujhe", "mera", "meri", "mere", "have", "level", "scale", "umar", "saal", "bed", "khana", "naha", "chal", "uth",
                    "dawa", "goli", "kuch", "kahi", "kisi", "koi", "bilkul", "theek", "zyada", "badha", "rehta", "hota", "hoti", "hote",
                    "around", "inside", "constant", "throbbing", "sharp", "dull", "slight", "upper", "lower", "right", "left", "aur"
                }
                for dp in dynamic_patterns:
                    dm = re.search(dp, low)
                    if dm:
                        cand = dm.group(1).strip()
                        if cand and cand.lower() not in stopwords_pain and len(cand) >= 3:
                            detected_other_loc = cand.title()
                            break

            if detected_other_loc:
                extracted['pain_location'] = detected_other_loc
                extracted['pain_location_other'] = detected_other_loc
            else:
                extracted['pain_location'] = 'Other'
                extracted['pain_location_other'] = ''

        # Pain Severity Level (Mandatory when pain is present): "level 6", "dard 7", "4 out of 10", "scale 5", "severity 8", "number 6", "score 7"
        pl_match = re.search(r'(?:level|scale|rate|rating|severity|darja|score|number|no|लेवल|तीव्रता|नंबर)\s*[:=]?\s*(\d{1,2}(?:\.\d+)?)', low)
        if not pl_match:
            pl_match = re.search(r'(\d{1,2}(?:\.\d+)?)\s*(?:/10|out of 10|\s*level|\s*darja|\s*severity|\s*score|\s*number)', low)
        if not pl_match:
            pl_match = re.search(r'(?:dard|pain|दर्द)\s+(?:hai\s+|है\s+)?(?:around\s+|lagbhag\s+)?(\d{1,2}(?:\.\d+)?)', low)
        if pl_match:
            try:
                pl_val = float(pl_match.group(1))
                if 1.0 <= pl_val <= 10.0:
                    extracted['pain_level'] = pl_val
            except ValueError:
                pass

        if 'pain_level' not in extracted:
            # Map spoken verbal intensity to standard numeric VAS scores
            if any(w in low for w in ["bohot zyada", "bura haal", "severe", "extreme", "unbearable", "tez dard", "बहुत दर्द", "तेज दर्द", "असहनीय दर्द", "bahut tez", "bahut zyada"]):
                extracted['pain_level'] = 8.0
            elif any(w in low for w in ["thoda", "halka", "mild", "slight", "थोड़ा", "हल्का"]):
                extracted['pain_level'] = 3.0
            elif any(w in low for w in ["madhyam", "moderate", "theek theek", "medium", "मध्यम"]):
                extracted['pain_level'] = 5.0
            else:
                extracted['pain_level'] = 5.0

    # 6. Comorbidities / Chronic Diseases (Devanagari, Roman Hindi, English)
    has_disease_mention = False
    unknown_disease_name = None

    # Check for explicit negative disease disclosure
    if any(w in low for w in ["koi bimari nahi", "koi bimari nahin", "koi bimari nhi", "koi bhi bimari nahi", "no disease", "no diseases", "no chronic condition", "no chronic diseases", "no illness", "nothing diagnosed", "bilkul swasth", "sugar bp nahi", "not diabetic", "i have no illness", "bimar nahi hu", "कोई बीमारी नहीं", "कोई रोग नहीं", "बिल्कुल ठीक", "कोई समस्या नहीं", "बीमारी नहीं"]):
        has_disease_mention = True
        extracted['diabetes'] = 0
        extracted['hypertension'] = 0
        extracted['heart_disease'] = 0
        extracted['arthritis'] = 0
        extracted['stroke'] = 0
        extracted['kidney_disease'] = 0
        extracted['respiratory_disease'] = 0
        extracted['other_chronic_condition'] = 0
        extracted['chronic_conditions_none'] = True
    else:
        # 1. Diabetes
        diabetes_synonyms = ["sugar", "diabetes", "diabetic", "madhumeh", "मधुमेह", "शुगर", "डायबिटीज", "डायबिटिक", "चीनी की बीमारी", "ब्लड शुगर", "chini ki bimari", "sugar ki bimari", "sugar problem", "sugar hai", "high sugar", "sugar rehta hai", "blood sugar", "type 2", "type 1", "insulin"]
        if any(w in low for w in diabetes_synonyms) or re.search(r'\b(sugar|diabetes|diabetic|madhumeh)\b|शुगर|डायबिटीज|मधुमेह', low):
            extracted['diabetes'] = 1
            has_disease_mention = True

        # 2. Hypertension / High BP
        hypertension_synonyms = ["bp", "blood pressure", "high blood pressure", "hypertension", "raktchap", "रक्तचाप", "बीपी", "बी पी", "ब्लड प्रेशर", "हाई बीपी", "high bp", "bp ki problem", "bp ki bimari", "bp badha", "bp rehta hai", "bp ki goli", "hypertensive", "rakt chap"]
        if any(w in low for w in hypertension_synonyms) or re.search(r'\b(bp|hypertension|blood pressure)\b|बीपी|रक्तचाप|ब्लड प्रेशर', low):
            extracted['hypertension'] = 1
            has_disease_mention = True

        # 3. Heart Disease
        heart_synonyms = ["heart", "dil ki bimari", "dil ki problem", "cardiac", "bypass", "stent", "pacemaker", "heart attack", "हृदय रोग", "हार्ट", "दिल की बीमारी", "दिल का दौरा", "कार्डियक", "dil ka daura", "seene me dard", "angina", "dil ki takleef", "cholesterol", "heart patient", "coronary", "dil ki dikkat"]
        if any(w in low for w in heart_synonyms) or re.search(r'\b(heart|cardiac|angina|bypass|pacemaker)\b|हार्ट|हृदय|कार्डियक', low):
            extracted['heart_disease'] = 1
            has_disease_mention = True

        # 4. Arthritis / Joint Pain
        arthritis_synonyms = ["gathiya", "गठिया", "arthritis", "अर्थराइटिस", "आर्थराइटिस", "जोड़ों का दर्द", "घुटनों का दर्द", "संधिवात", "jodon ka dard", "joint swelling", "joint pain", "jodo me dard", "ghutno ka dard", "ghutne me dard", "ghutne kharab", "sandhivata", "osteoarthritis", "rheumatoid", "haddi ki bimari", "joints pain", "gathiya bai"]
        if any(w in low for w in arthritis_synonyms) or re.search(r'\b(gathiya|arthritis|sandhivata)\b|गठिया|अर्थराइटिस|आर्थराइटिस|संधिवात', low):
            extracted['arthritis'] = 1
            has_disease_mention = True

        # 5. Stroke / Paralysis
        stroke_synonyms = ["lakwa", "लकवा", "stroke", "paralysis", "स्ट्रोक", "पैरालिसिस", "पक्षाघात", "falij", "ardhang", "brain stroke", "brain attack", "paralytic", "pakshaghat"]
        if any(w in low for w in stroke_synonyms) or re.search(r'\b(lakwa|stroke|paralysis|falij)\b|लकवा|स्ट्रोक|पैरालिसिस', low):
            extracted['stroke'] = 1
            has_disease_mention = True

        # 6. Kidney Disease
        kidney_synonyms = ["kidney", "gurda", "गुर्दा", "किडनी", "डायलिसिस", "dialysis", "creatinine", "renal disease", "renal", "kidney failure", "gurde ki bimari", "kidney problem", "kidney trouble", "mutra rog", "gurde me pathri"]
        if any(w in low for w in kidney_synonyms) or re.search(r'\b(kidney|gurda|dialysis|creatinine|renal)\b|किडनी|गुर्दा|डायलिसिस', low):
            extracted['kidney_disease'] = 1
            has_disease_mention = True

        # 7. Respiratory Disease / Asthma
        respiratory_synonyms = ["asthma", "दमा", "अस्थमा", "सांस फूलना", "सांस की बीमारी", "इन्हेलर", "सीओपीडी", "dama", "saans phoolna", "saans foolna", "respiratory", "inhaler", "saans ki bimari", "copd", "bronchitis", "saans lene me dikkat", "saans ki problem", "saans lene me takleef", "wheezing", "damaphool"]
        if any(w in low for w in respiratory_synonyms) or re.search(r'\b(asthma|dama|copd|bronchitis|inhaler)\b|अस्थमा|दमा|इन्हेलर', low):
            extracted['respiratory_disease'] = 1
            has_disease_mention = True

        # 8. Other chronic conditions & unlisted diseases
        known_terms = ["sugar", "diabetes", "diabetic", "madhumeh", "bp", "blood pressure", "hypertension", "raktchap", "heart disease", "heart", "cardiac", "bypass", "stent", "pacemaker", "arthritis", "gathiya", "joint pain", "stroke", "paralysis", "lakwa", "kidney disease", "kidney", "gurda", "dialysis", "asthma", "dama", "respiratory disease", "respiratory", "copd", "bronchitis"]
        common_other_dict = {
            "thyroid": "Thyroid",
            "cancer": "Cancer",
            "parkinson": "Parkinson's Disease",
            "alzheimer": "Alzheimer's Disease",
            "dementia": "Dementia",
            "epilepsy": "Epilepsy",
            "liver": "Liver Disease"
        }
        detected_other = []
        for o_k, o_label in common_other_dict.items():
            if o_k in low:
                detected_other.append(o_label)

        patterns = [
            r"(?:i have|i suffer from|diagnosed with|suffering from)\s+([a-z][a-z ,'-]{2,80})",
            r"(?:meri bimari hai|bimari hai|rog hai)\s+([a-z][a-z ,'-]{2,80})",
            r"(?:mujhe|meri)\s+([a-z][a-z ,'-]{2,80})\s+(?:ki\s+bimari|bimari|ka\s+rog|rog|disease)\b",
            r"(?:mujhe|meri)\s+([a-z][a-z ,'-]{2,80})\s+(?:ki\s+dikkat|ki\s+pareshani|ki\s+problem)\b"
        ]
        non_disease_words = {
            "naha", "nahana", "nahane", "nahata", "nahati",
            "kha", "khana", "khane", "khata", "khati",
            "chal", "chalna", "chalne", "chalta", "chalti",
            "uth", "uthna", "uthne", "uthta", "uthti", "ut", "utna", "utne",
            "pehan", "pehanna", "pehanne", "pehenta", "pehenti",
            "toilet", "shauchalaya", "latrine",
            "dard", "pain", "umar", "saal", "age", "years", "old",
            "wazan", "weight", "kg", "kilo", "height", "lambai", "cm",
            "khud", "sahara", "madad", "help", "support",
            "dawa", "dawai", "dawaiyan", "goli", "goliyan", "tablet", "tablets", "medicine", "medicines",
            "sakta", "sakti", "sakte", "karta", "karti", "karte",
            "purush", "mahila", "male", "female", "aadmi", "aurat",
            "kuch", "bhi", "koi", "nahi", "nhi", "kripya", "theek", "sahi",
            "sune", "sunna", "sunne", "sunai", "sunta", "sunti", "kaan", "hearing", "hear",
            "bed", "bistar", "kursi", "palang", "khat", "chaarpai",
            "dikkat", "pareshani", "takleef", "taklif", "problem", "issue",
            "mood", "depression", "udas", "udasi"
        }
        for pattern in patterns:
            match = re.search(pattern, low)
            if match:
                phrase = re.split(r"[.;]|\b(?:hai|tha|thi|the|rehta hai|rehti hai|lekin|but|aur mai|aur me|aur hum|mai|hum|khud|and i|parantu)\b", match.group(1))[0].strip(" .-")
                parts = re.split(r",|\band\b|\baur\b", phrase)
                for part in parts:
                    candidate = part.strip(" '-")
                    if (candidate and len(candidate) >= 3
                            and not any(term == candidate or term in candidate for term in known_terms)
                            and candidate not in {"no", "none", "koi nahi", "nothing"}
                            and not any(w in candidate.split() for w in non_disease_words)):
                        detected_other.append(candidate.title())

        if detected_other:
            unknown_disease_name = ", ".join(list(dict.fromkeys(detected_other)))[:60]
            extracted["other_chronic_condition"] = 1
            has_disease_mention = True

    if unknown_disease_name:
        extracted["other_disease_name"] = unknown_disease_name
    extracted["disease_status_provided"] = has_disease_mention

    # 7. Mood / Depression Score (0-15 scale: 0 Normal, 5 Mild, 10 Moderate, 15 Severe)
    # Checks explicit numerical scores, Hindi number words, and clinical qualitative expressions
    mood_num_words = {
        "zero": 0, "ek": 1, "do": 2, "teen": 3, "chaar": 4, "panch": 5, "paanch": 5, "chheh": 6, "saat": 7, "aath": 8, "nau": 9, "das": 10,
        "शून्य": 0, "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पाँच": 5, "पांच": 5, "छह": 6, "सात": 7, "आठ": 8, "नौ": 9, "दस": 10
    }
    mood_match = re.search(r'(?:mood|depression|udas|udasi|udaasi|डिप्रेशन|मूड|उदासी)\s*(?:score|level|darja)?\s*(?:is|hai|h|:|=)?\s*(\d{1,2}(?:\.\d+)?|zero|ek|do|teen|chaar|panch|paanch|chheh|saat|aath|nau|das|शून्य|एक|दो|तीन|चार|पाँच|पांच|छह|सात|आठ|नौ|दस)', low)
    if not mood_match:
        mood_match = re.search(r'(\d{1,2}(?:\.\d+)?)\s*(?:/15|out of 15)?\s*(?:mood|depression score|depression|udas|udasi|udaasi)', low)

    if mood_match:
        raw_m = mood_match.group(1)
        if raw_m in mood_num_words:
            extracted["depression_score"] = float(mood_num_words[raw_m])
        else:
            try:
                mood_val = float(raw_m)
                if 0 <= mood_val <= 15:
                    extracted["depression_score"] = mood_val
            except ValueError:
                pass

    if "depression_score" not in extracted:
        # Qualitative normal / healthy mood (Score = 0.0)
        mood_normal_phrases = [
            "mood theek", "mood achha", "mood accha", "mood sahi", "mood badhiya", "mood badiya", "mood normal",
            "khush rehta", "khush rehti", "happy", "no depression", "depression nahi", "koi depression nahi",
            "udas nahi", "udaasi nahi", "udasi nahi", "koi udasi nahi", "mann theek", "man theek", "mood fine",
            "feeling fine", "feeling good", "not depressed",
            "मूड ठीक", "मूड अच्छा", "मूड बढ़िया", "मूड बढ़िया", "मूड सामान्य", "खुश रहता", "खुश रहती",
            "कोई डिप्रेशन नहीं", "डिप्रेशन नहीं", "कोई उदासी नहीं", "उदास नहीं", "मन ठीक रहता", "मूड सही"
        ]
        # Qualitative depressive symptoms / sad mood (Score = 6.0)
        mood_sad_phrases = [
            "udas rehta", "udas rehti", "udas hu", "bahut udas", "mann udas", "man udas", "mann nahi lagta", "man nahi lagta",
            "udaasi rehti", "udasi rehti", "depression rehta", "depression hai", "depression me hu", "mood kharab", "mood low",
            "mood down", "feeling depressed", "feel sad", "often sad",
            "उदास रहता", "उदास रहती", "बहुत उदास", "उदासी रहती", "मन उदास", "मन नहीं लगता", "डिप्रेशन रहता",
            "डिप्रेशन है", "मूड खराब", "मूड ठीक नहीं", "उदास हूँ"
        ]
        if any(w in low for w in mood_normal_phrases) or re.search(r'\b(?:mood|मूड)\s+(?:theek|accha|achha|normal|sahi|badhiya|ठीक|अच्छा|सामान्य)\b', low):
            extracted["depression_score"] = 0.0
        elif any(w in low for w in mood_sad_phrases) or re.search(r'\b(?:udas|udasi|udaasi|depression|उदासी|उदास|डिप्रेशन)\b', low):
            extracted["depression_score"] = 6.0

    # Hearing Impairment (0: Normal / Corrected, 1: Impaired)
    hearing_normal_phrases = [
        "hearing normal", "hear normally", "hearing is normal", "hearing is fine",
        "sunai theek deta", "theek sunai deta", "sahi sunai deta", "achha sunai deta", "accha sunai deta",
        "sunai theek", "theek sunai", "sunai sahi", "sunai accha", "sunai achha",
        "sunne me koi dikkat", "sunne mein koi dikkat", "sunne me koi takleef", "sunne me koi pareshani",
        "sune me koi dikkat", "sune mein koi dikkat", "sune mai koi dikkat", "sunne mai koi dikkat",
        "sune me koi takleef", "sune mai koi takleef", "sune me koi pareshani", "sune mai koi pareshani",
        "sune me koi problem", "sune mai koi problem", "sune me theek", "sune me sahi", "sune mai theek",
        "sune me dikkat nahi", "sune mai dikkat nahi", "sunne me dikkat nahi", "sunne mai dikkat nahi",
        "sunai me koi dikkat", "sunai mein koi dikkat", "sunai mai koi dikkat", "sunai me koi dikkat nahi",
        "mujhe sune mai koi dikkat", "mujhe sune me koi dikkat", "mujhe sunne mai koi dikkat", "mujhe sunne me koi dikkat",
        "no hearing problem", "no hearing issue", "no hearing trouble", "kaan theek", "kaan bilkul theek", "kaan sahi",
        "hear well", "i can hear well", "normal hearing", "hearing good", "aawaz theek sunai deti",
        "सुनाई ठीक देता है", "सुनने में कोई दिक्कत नहीं", "सुनने में कोई परेशानी नहीं", "सुनने में कोई तकलीफ नहीं",
        "सुनने में ठीक", "सुने में ठीक", "सुने में कोई दिक्कत नहीं", "सुनाई ठीक है",
        "कान ठीक हैं", "कान ठीक है", "कान बिल्कुल ठीक हैं", "सही सुनाई देता है", "सामान्य सुनाई देता है", "कोई हियरिंग प्रॉब्लम नहीं"
    ]
    hearing_impaired_phrases = [
        "hearing problem", "hearing issue", "hearing trouble", "hearing impairment", "cannot hear", "can't hear",
        "hard of hearing", "hearing loss", "hearing aid", "sunai nahi deta", "sunai nahi deti", "kam sunai",
        "sunai kam", "sunne me dikkat", "sunne mein dikkat", "sunne me pareshani", "sunne mein pareshani",
        "sune me dikkat", "sune mein dikkat", "sune mai dikkat", "sune me pareshani", "sune mai pareshani",
        "sunne me takleef", "sunne mein takleef", "sune me takleef", "sune mai takleef",
        "kaan se kam sunta", "kaan se kam sunai", "bahra", "deaf",
        "ooncha sunta", "uncha sunta", "aawaz kam aati", "kaan me dikkat", "kaan me machine", "hearing machine",
        "कम सुनाई देता है", "सुनाई कम देता है", "सुनाई नहीं देता", "सुनने में दिक्कत", "सुनने में परेशानी",
        "सुनने में तकलीफ", "कान से कम सुनाई देता", "कान में दिक्कत", "ऊंचा सुनता हूँ", "ऊँचा सुनता हूँ",
        "आवाज कम आती है", "बहरा", "हियरिंग प्रॉब्लम", "कान की मशीन"
    ]

    hearing_norm_detected = (
        any(w in low for w in hearing_normal_phrases) or
        re.search(r'(?:sunne|sune|sunna|suna|hearing|hear|kaan|kan|sunai|कान|सुने|सुनने|सुनाई).{0,25}(?:koi\s+(?:bhi\s+)?dikkat|koi\s+(?:bhi\s+)?pareshani|koi\s+(?:bhi\s+)?takleef|koi\s+(?:bhi\s+)?problem|dikkat\s+(?:nahi|nhi)|pareshani\s+(?:nahi|nhi)|takleef\s+(?:nahi|nhi)|theek|bilkul\s+theek|sahi|normal|fine|well|good|कोई\s+दिक्कत|कोई\s+परेशानी|ठीक|सामान्य)', low)
    )
    hearing_imp_detected = (
        (any(w in low for w in hearing_impaired_phrases) and not any(neg in low for neg in ["koi dikkat nahi", "dikkat nahi", "koi pareshani nahi", "pareshani nahi", "koi takleef nahi", "takleef nahi", "koi problem nahi", "problem nahi", "dikkat nhi", "koi dikkat nhi"])) or
        (re.search(r'(?:sunne|sune|sunna|suna|hearing|hear|kaan|kan|sunai|कान|सुनाई|सुनने|सुने).{0,25}(?:dikkat|pareshani|takleef|problem|issue|kam|loss|aid|nahi\s+deta|दिक्कत|परेशानी|तकलीफ|कम|नहीं\s+देता)\b', low) and not re.search(r'\b(?:koi|kisi|bina)\s+(?:kisi\s+)?(?:bhi\s+)?(?:dikkat|takleef|taklif|pareshani|problem)\b|\b(?:dikkat|takleef|taklif|pareshani|problem)\s+(?:nahi|nhi|na|mat|no|not)\b', low))
    )

    if hearing_norm_detected:
        extracted["hearing_impairment"] = 0
    elif hearing_imp_detected:
        extracted["hearing_impairment"] = 1

    # 8. Medication Count (Devanagari, Hindi, English)
    word_to_num = {
        "zero": 0, "ek": 1, "do": 2, "teen": 3, "chaar": 4, "panch": 5, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5,
        "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पाँच": 5, "पांच": 5, "छह": 6, "सात": 7, "आठ": 8, "शून्य": 0
    }
    if any(w in low for w in ["koi dawai nahi", "no medicine", "no medicines", "zero medicines", "zero dawai", "0 medicine", "0 dawai", "dawai nahi leta", "dawai nahi", "no meds", "no pills", "कोई दवाई नहीं", "कोई दवा नहीं", "दवा नहीं लेता", "दवाई नहीं लेता", "दवाई नहीं"]):
        extracted['medication_count'] = 0
    else:
        med_tokens = r'(?:dawai|dawa|dawaiyan|medicine|medicines|tablet|tablets|meds|goli|goliyan|pill|pills|capsule|capsules|दवाई|दवा|दवाइयां|दवाइयाँ|गोली|गोलियां|गोलियाँ|टैबलेट)'
        med_match = re.search(rf'(\d+|zero|ek|do|teen|chaar|panch|one|two|three|four|five|एक|दो|तीन|चार|पाँच|पांच|छह|सात|आठ)\s*(?:daily\s+)?{med_tokens}', low)
        if not med_match:
            med_match = re.search(rf'(?:takes?|taking|take|leta hu|leti hu|khata hu|khati hu|लेता हूँ|लेती हूँ)\s*(\d+|zero|ek|do|teen|chaar|panch|one|two|three|four|five|एक|दो|तीन|चार|पाँच|पांच)\s*(?:daily\s+)?{med_tokens}', low)
        if not med_match:
            med_match = re.search(rf'{med_tokens}\s*(?:hai|hain|leta hu|leti hu|h|है|लेता हूँ|लेती हूँ)?\s*(\d+|zero|ek|do|teen|chaar|panch|one|two|three|four|five|एक|दो|तीन|चार|पाँच|पांच)', low)
        if med_match:
            raw_v = med_match.group(1)
            if raw_v in word_to_num:
                extracted['medication_count'] = word_to_num[raw_v]
            else:
                try:
                    m_val = int(raw_v)
                    if 0 <= m_val <= 25:
                        extracted['medication_count'] = m_val
                except ValueError:
                    pass

    # 8. Comprehensive Audit: Check ALL Clinical Dimensions
    # We audit: diseases, eating, toileting, bathing, dressing, moving, walking, pain, medications, age
    ps = prior_state or {}

    def is_ps_valid(k):
        val = ps.get(k)
        return val is not None and val != ""

    has_prior_diseases = bool(ps.get("chronic_conditions_none")) or bool(ps.get("disease_status_provided")) or any(
        int(ps.get(k, 0)) == 1 for k in ['diabetes', 'hypertension', 'heart_disease', 'arthritis', 'stroke', 'kidney_disease', 'respiratory_disease', 'other_chronic_condition']
    )

    checklist = {
        "age": {
            "title": "Age (Umar)",
            "status": "provided" if (("age" in extracted and extracted["age"] >= 60) or (is_ps_valid("age") and int(ps.get("age", 0)) >= 60)) else "missing",
            "value": extracted.get("age", ps.get("age")),
            "question_hi": "Aapki umar kitne saal hai (ElderCare ke liye 60 saal ya usse adhik)?",
            "question_en": "What is your age in years (must be 60 or above for senior care)?"
        },
        "gender": {
            "title": "Gender (Ling)",
            "status": "provided" if ("gender" in extracted or is_ps_valid("gender")) else "missing",
            "value": "Male (Purush)" if (extracted.get("gender") == 'M' or ps.get("gender") == 'M') else ("Female (Mahila)" if (extracted.get("gender") == 'F' or ps.get("gender") == 'F') else None),
            "question_hi": "Aapka gender kya hai - Purush (Male) ya Mahila (Female)?",
            "question_en": "What is your gender - Male or Female?"
        },
        "weight": {
            "title": "Weight (kg)",
            "status": "provided" if (("weight_kg" in extracted and extracted["weight_kg"] >= 35) or (is_ps_valid("weight_kg") and float(ps.get("weight_kg", 0)) >= 35)) else "missing",
            "value": extracted.get("weight_kg", ps.get("weight_kg")),
            "question_hi": "Aapka wazan kilogram mein kitna hai (kam se kam 35 kg)?",
            "question_en": "What is your weight in kilograms (standard minimum 35 kg)?"
        },
        "height": {
            "title": "Height (cm)",
            "status": "provided" if (("height_cm" in extracted and extracted["height_cm"] >= 120) or (is_ps_valid("height_cm") and float(ps.get("height_cm", 0)) >= 120)) else "missing",
            "value": extracted.get("height_cm", ps.get("height_cm")),
            "question_hi": "Aapki lambai centimeter mein kitni hai (kam se kam 120 cm)?",
            "question_en": "What is your height in centimetres (standard minimum 120 cm)?"
        },
        "mood": {
            "title": "Mood Score (Udaasi / Depression)",
            "status": "provided" if ("depression_score" in extracted or is_ps_valid("depression_score")) else "missing",
            "value": f"{extracted.get('depression_score', ps.get('depression_score'))} / 15" if ("depression_score" in extracted or is_ps_valid("depression_score")) else None,
            "question_hi": "Aapka mood kaisa rehta hai - theek rehta hai ya udaasi rehti hai? (Score 0-15)",
            "question_en": "How is your mood - is it generally normal or do you feel depressed/sad? (Score 0-15)"
        },
        "hearing": {
            "title": "Hearing (Sunna / Kaan)",
            "status": "provided" if ("hearing_impairment" in extracted or is_ps_valid("hearing_impairment")) else "missing",
            "value": "Normal" if extracted.get("hearing_impairment", ps.get("hearing_impairment")) == 0 else ("Impaired" if extracted.get("hearing_impairment", ps.get("hearing_impairment")) == 1 else None),
            "question_hi": "Kya aapko sunne mein koi dikkat hoti hai ya sunai theek deta hai?",
            "question_en": "Do you have any difficulty hearing or is your hearing normal?"
        },
        "diseases": {
            "title": "Diseases (Bimari / Comorbidities)",
            "status": "provided" if (has_disease_mention or has_prior_diseases) else "missing",
            "value": [k for k in ['diabetes', 'hypertension', 'heart_disease', 'arthritis', 'stroke', 'kidney_disease', 'respiratory_disease'] if extracted.get(k) == 1 or ps.get(k) == 1] or ('None' if (extracted.get('chronic_conditions_none') or ps.get('chronic_conditions_none')) else None),
            "question_hi": "Kya aapko Diabetes, High BP, Dil ki bimari, Gathiya (Arthritis), Dama (Asthma) ya koi aur bimari hai?",
            "question_en": "Do you have any chronic conditions such as Diabetes, High BP, Heart disease, Arthritis, Asthma, or Kidney disease?"
        },
        "eating": {
            "title": "Eating (Khana Khana)",
            "status": "provided" if ("eating" in extracted or is_ps_valid("eating")) else "missing",
            "value": extracted.get("eating", ps.get("eating")),
            "question_hi": "Khana khana aap khud kar pate hain ya kisi ki madad lagti hai?",
            "question_en": "Can you eat meals independently or do you need assistance?"
        },
        "toileting": {
            "title": "Toileting (Shauchalaya / Toilet)",
            "status": "provided" if ("toileting" in extracted or is_ps_valid("toileting")) else "missing",
            "value": extracted.get("toileting", ps.get("toileting")),
            "question_hi": "Toilet (shauchalaya) khud ja pate hain ya kisi ka sahara chahiye?",
            "question_en": "Can you use the toilet independently or do you require help?"
        },
        "bathing": {
            "title": "Bathing (Nahana)",
            "status": "provided" if ("bathing" in extracted or is_ps_valid("bathing")) else "missing",
            "value": extracted.get("bathing", ps.get("bathing")),
            "question_hi": "Nahane me kya aapko kisi ka sahara ya madad chahiye?",
            "question_en": "Do you need help with bathing or can you bathe alone?"
        },
        "dressing": {
            "title": "Dressing (Kapde Pehanna)",
            "status": "provided" if ("dressing" in extracted or is_ps_valid("dressing")) else "missing",
            "value": extracted.get("dressing", ps.get("dressing")),
            "question_hi": "Kapde pehanna khud kar lete hain ya madad lagti hai?",
            "question_en": "Are you able to dress yourself independently or do you need help?"
        },
        "moving": {
            "title": "Transferring (Uthna-Baithna)",
            "status": "provided" if ("moving" in extracted or is_ps_valid("moving")) else "missing",
            "value": extracted.get("moving", ps.get("moving")),
            "question_hi": "Bistar ya kursi se uthne-baithne me sahara chahiye ya khud uth jate hain?",
            "question_en": "Do you need assistance getting in and out of bed or a chair?"
        },
        "walking": {
            "title": "Walking (Chalna-Phirna)",
            "status": "provided" if ("walking" in extracted or is_ps_valid("walking")) else "missing",
            "value": extracted.get("walking", ps.get("walking")),
            "question_hi": "Chalna-phirna kaisa hai - bina sahare chalte hain, walker/chhadi se ya chal nahi pate?",
            "question_en": "How is your mobility - walking independently, using a cane/walker, or unable to walk?"
        },
        "pain": {
            "title": "Pain Status (Dard)",
            "status": "provided" if (("pain_present" in extracted and (extracted["pain_present"] == 0 or ("pain_location" in extracted and "pain_level" in extracted and float(extracted.get("pain_level", 0)) >= 1))) or (is_ps_valid("pain_present") and (int(ps.get("pain_present", 0)) == 0 or (is_ps_valid("pain_location") and is_ps_valid("pain_level") and float(ps.get("pain_level", 0)) >= 1)))) else "missing",
            "value": f"{extracted.get('pain_location_other') or extracted.get('pain_location', ps.get('pain_location', ''))} (Severity {extracted.get('pain_level', ps.get('pain_level', ''))}/10)" if (extracted.get("pain_present") == 1 or ps.get("pain_present") == 1) else ("None" if (extracted.get("pain_present") == 0 or ps.get("pain_present") == 0) else None),
            "question_hi": "Kya shareer me dard hai? Agar dard hai toh kis jagah hai aur 1 se 10 scale par dard kitna severe hai (severity number batayein)?",
            "question_en": "Do you have body pain? If so, where is the pain and what is the mandatory severity number from 1 to 10?"
        },
        "medications": {
            "title": "Daily Medications (Dawaiyan)",
            "status": "provided" if ("medication_count" in extracted or is_ps_valid("medication_count")) else "missing",
            "value": extracted.get("medication_count", ps.get("medication_count")),
            "question_hi": "Rozana kitni dawaiyan (tablets/goliyan) lete hain?",
            "question_en": "How many daily prescription medicines or tablets do you take?"
        }
    }
    missing_fields = [k for k in CORE_CLINICAL_FIELDS if checklist[k]["status"] == "missing"]
    inquiry_keys = missing_fields

    inquiries = [
        {
            "key": k,
            "title": checklist[k]["title"],
            "question_hi": checklist[k]["question_hi"],
            "question_en": checklist[k]["question_en"]
        }
        for k in inquiry_keys
    ]

    # Formulate conversational Assistant Speech
    if not missing_fields:
        assistant_voice_hindi = "Shabash! Aapki bimariyan, eating, toileting aur sabhi zaroori health jankari audio se extract karke form me bhar di gayi hai. Kuch bhi baki nahi raha. Ab aap 'Run Final Assessment' par click karke apni report dekh sakte hain."
        assistant_voice_english = "Excellent! All your clinical information including chronic diseases, eating, toileting, and mobility have been extracted into the form. Nothing was missed. You can now click 'Run Final Assessment' to generate your report."
        is_ready = True
    else:
        # Ask top missing inquiries clearly
        top_inquiries = inquiries[:3]
        hi_questions = " ".join([f"{idx+1}. {inq['question_hi']}" for idx, inq in enumerate(top_inquiries)])
        en_questions = " ".join([f"{idx+1}. {inq['question_en']}" for idx, inq in enumerate(top_inquiries)])

        assistant_voice_hindi = f"Maine aapki jankari form me update kar di hai. Lekin sahi assessment ke liye kripya ye bhi batayein: {hi_questions}"
        assistant_voice_english = f"I have filled your known details into the form. For an accurate clinical assessment, please also tell us: {en_questions}"
        is_ready = False

    return {
        "success": True,
        "transcript": t,
        "extracted": extracted,
        "missing_fields": missing_fields,
        "checklist": checklist,
        "inquiries": inquiries,
        "next_inquiry": inquiries[0] if inquiries else None,
        "is_ready_for_assessment": is_ready,
        "feedback": {
            "hindi": assistant_voice_hindi,
            "english": assistant_voice_english
        }
    }

def transcribe_audio_file(file_path: str, language: str = "hi-IN") -> tuple[bool, str, str]:
    """
    Attempts to transcribe an audio file (.wav, .flac) using SpeechRecognition.
    Returns (success, transcript, error_message).
    """
    try:
        import speech_recognition as sr
        r = sr.Recognizer()
        with sr.AudioFile(file_path) as source:
            audio_data = r.record(source)
            # Try specified language (hi-IN or en-US)
            transcript = r.recognize_google(audio_data, language=language)
            return True, transcript, ""
    except Exception as e:
        return False, "", str(e)
