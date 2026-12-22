// Poster templates and colour themes for Marketing, shared by the server's
// poster drawing (poster-render.js) and the app's template picker. The same
// templates are built into the website's Marketing Studio. In the text,
// {year} is the coming admission year ("2027–28"), {yr} the current school
// year, {camp} the summer camp year, {ny} the new year and {link} the
// campaign's link.
const TEMPLATES = [
  {
    "key": "admissions",
    "name": "Admissions open",
    "emoji": "🎒",
    "theme": "sky",
    "decoration": "confetti",
    "photo": "site:hero",
    "qr": true,
    "season": [
      11,
      12,
      1,
      2,
      3,
      4
    ],
    "text": {
      "en": {
        "headline": "Admissions open {year}",
        "tagline": "A joyful start to a bright future",
        "points": [
          "Daycare · Playgroup · Nursery · Jr. KG · Sr. KG",
          "Hands-on Kreedo learning",
          "CCTV-secured campus",
          "Transport available"
        ],
        "cta": "Enquire today",
        "caption": "Admissions are open for {year} at Vellora English Medium Preschool, Handewadi Road, Pune! 🎒\nDaycare, Playgroup, Nursery, Junior KG and Senior KG with hands-on Kreedo learning.\nCall or WhatsApp 97629 53034, or enquire here: {link}"
      },
      "mr": {
        "headline": "प्रवेश सुरू {year}",
        "tagline": "आनंदी सुरुवात, उज्ज्वल भविष्य",
        "points": [
          "डेकेअर · प्लेग्रुप · नर्सरी · ज्युनियर केजी · सिनियर केजी",
          "क्रीडो पद्धतीने प्रत्यक्ष अनुभवातून शिक्षण",
          "सीसीटीव्ही सुरक्षित परिसर",
          "वाहतूक सुविधा उपलब्ध"
        ],
        "cta": "आजच चौकशी करा",
        "caption": "वेल्लोरा इंग्लिश मीडियम प्रीस्कूल, हांडेवाडी रोड, पुणे येथे {year} साठी प्रवेश सुरू! 🎒\nडेकेअर, प्लेग्रुप, नर्सरी, ज्युनियर केजी आणि सिनियर केजी.\nकॉल किंवा व्हॉट्सॲप करा: 97629 53034, किंवा येथे चौकशी करा: {link}"
      },
      "hi": {
        "headline": "प्रवेश प्रारंभ {year}",
        "tagline": "खुशियों भरी शुरुआत, उज्ज्वल भविष्य",
        "points": [
          "डेकेयर · प्लेग्रुप · नर्सरी · जूनियर केजी · सीनियर केजी",
          "क्रीडो पद्धति से अनुभव द्वारा सीखना",
          "सीसीटीवी से सुरक्षित परिसर",
          "परिवहन सुविधा उपलब्ध"
        ],
        "cta": "आज ही पूछताछ करें",
        "caption": "वेल्लोरा इंग्लिश मीडियम प्रीस्कूल, हांडेवाडी रोड, पुणे में {year} के लिए प्रवेश प्रारंभ! 🎒\nडेकेयर, प्लेग्रुप, नर्सरी, जूनियर केजी और सीनियर केजी।\nकॉल या व्हाट्सऐप करें: 97629 53034, या यहाँ पूछताछ करें: {link}"
      }
    }
  },
  {
    "key": "open-house",
    "name": "Open house / school visit",
    "emoji": "🏫",
    "theme": "leaf",
    "decoration": "balloons",
    "photo": "site:playgroup",
    "qr": true,
    "season": [
      12,
      1,
      2,
      3
    ],
    "text": {
      "en": {
        "headline": "Open House",
        "tagline": "Come and see our classrooms, meet our teachers",
        "points": [
          "Saturday · 10 AM to 1 PM",
          "Explore the Kreedo learning corner",
          "Fun activities for children",
          "Ask us about admissions {year}"
        ],
        "cta": "Book your visit",
        "caption": "Open House at Vellora English Medium Preschool! 🏫\nSee our classrooms, meet our teachers and let your child try our hands-on activities.\nSaturday, 10 AM to 1 PM. Book your visit: 97629 53034 or {link}"
      },
      "mr": {
        "headline": "ओपन हाऊस",
        "tagline": "आमचे वर्ग पाहा, आमच्या शिक्षकांना भेटा",
        "points": [
          "शनिवार · सकाळी 10 ते दुपारी 1",
          "क्रीडो लर्निंग कॉर्नर पाहा",
          "मुलांसाठी मजेदार उपक्रम",
          "प्रवेश {year} बद्दल माहिती"
        ],
        "cta": "भेट निश्चित करा",
        "caption": "वेल्लोरा इंग्लिश मीडियम प्रीस्कूलमध्ये ओपन हाऊस! 🏫\nआमचे वर्ग पाहा, शिक्षकांना भेटा आणि मुलांना आमचे उपक्रम अनुभवू द्या.\nशनिवार, सकाळी 10 ते दुपारी 1. भेटीसाठी: 97629 53034 किंवा {link}"
      },
      "hi": {
        "headline": "ओपन हाउस",
        "tagline": "हमारी कक्षाएँ देखें, हमारे शिक्षकों से मिलें",
        "points": [
          "शनिवार · सुबह 10 से दोपहर 1",
          "क्रीडो लर्निंग कॉर्नर देखें",
          "बच्चों के लिए मज़ेदार गतिविधियाँ",
          "प्रवेश {year} की जानकारी"
        ],
        "cta": "अपनी विज़िट बुक करें",
        "caption": "वेल्लोरा इंग्लिश मीडियम प्रीस्कूल में ओपन हाउस! 🏫\nहमारी कक्षाएँ देखें, शिक्षकों से मिलें और बच्चों को हमारी गतिविधियाँ आज़माने दें।\nशनिवार, सुबह 10 से दोपहर 1. विज़िट के लिए: 97629 53034 या {link}"
      }
    }
  },
  {
    "key": "daycare",
    "name": "Daycare",
    "emoji": "🧸",
    "theme": "ocean",
    "decoration": "stars",
    "photo": "site:daycare",
    "qr": true,
    "text": {
      "en": {
        "headline": "Daycare that feels like home",
        "tagline": "9 AM to 6 PM · 6 months to 12 years",
        "points": [
          "Caring, attentive staff",
          "Play, rest and activity time",
          "CCTV-secured campus",
          "Transport available"
        ],
        "cta": "Ask about daycare",
        "caption": "Looking for a safe, caring daycare near Handewadi Road? 🧸\nVellora Daycare is open 9 AM to 6 PM for children from 6 months to 12 years.\nCall or WhatsApp 97629 53034, or enquire: {link}"
      },
      "mr": {
        "headline": "घरासारखे प्रेमळ डेकेअर",
        "tagline": "सकाळी 9 ते संध्याकाळी 6 · 6 महिने ते 12 वर्षे",
        "points": [
          "काळजी घेणारे, प्रेमळ कर्मचारी",
          "खेळ, विश्रांती आणि उपक्रम",
          "सीसीटीव्ही सुरक्षित परिसर",
          "वाहतूक सुविधा उपलब्ध"
        ],
        "cta": "डेकेअरबद्दल विचारा",
        "caption": "हांडेवाडी रोडजवळ सुरक्षित आणि प्रेमळ डेकेअर हवे आहे? 🧸\nवेल्लोरा डेकेअर: सकाळी 9 ते संध्याकाळी 6, 6 महिने ते 12 वर्षांच्या मुलांसाठी.\nकॉल किंवा व्हॉट्सॲप: 97629 53034, किंवा चौकशी: {link}"
      },
      "hi": {
        "headline": "घर जैसा प्यारा डेकेयर",
        "tagline": "सुबह 9 से शाम 6 · 6 महीने से 12 साल",
        "points": [
          "देखभाल करने वाला स्नेही स्टाफ़",
          "खेल, आराम और गतिविधियाँ",
          "सीसीटीवी से सुरक्षित परिसर",
          "परिवहन सुविधा उपलब्ध"
        ],
        "cta": "डेकेयर के बारे में पूछें",
        "caption": "हांडेवाडी रोड के पास सुरक्षित और स्नेही डेकेयर चाहिए? 🧸\nवेल्लोरा डेकेयर: सुबह 9 से शाम 6, 6 महीने से 12 साल के बच्चों के लिए।\nकॉल या व्हाट्सऐप: 97629 53034, या पूछताछ: {link}"
      }
    }
  },
  {
    "key": "summer-camp",
    "name": "Summer camp",
    "emoji": "☀️",
    "theme": "sunshine",
    "decoration": "confetti",
    "photo": null,
    "qr": true,
    "season": [
      3,
      4,
      5
    ],
    "text": {
      "en": {
        "headline": "Summer Camp {camp}",
        "tagline": "Art, music, games and lots of fun",
        "points": [
          "Art & craft",
          "Music & dance",
          "Stories & games",
          "Limited seats"
        ],
        "cta": "Register now",
        "caption": "Summer Camp {camp} at Vellora! ☀️\nArt and craft, music and dance, stories and games for little ones.\nLimited seats. Call or WhatsApp 97629 53034, or register: {link}"
      },
      "mr": {
        "headline": "समर कॅम्प {camp}",
        "tagline": "कला, संगीत, खेळ आणि भरपूर मजा",
        "points": [
          "चित्रकला व हस्तकला",
          "संगीत व नृत्य",
          "गोष्टी व खेळ",
          "मर्यादित जागा"
        ],
        "cta": "आजच नाव नोंदवा",
        "caption": "वेल्लोरामध्ये समर कॅम्प {camp}! ☀️\nचित्रकला, हस्तकला, संगीत, नृत्य, गोष्टी आणि खेळ.\nमर्यादित जागा. कॉल किंवा व्हॉट्सॲप: 97629 53034, किंवा नोंदणी: {link}"
      },
      "hi": {
        "headline": "समर कैंप {camp}",
        "tagline": "कला, संगीत, खेल और ढेर सारी मस्ती",
        "points": [
          "चित्रकला व हस्तकला",
          "संगीत व नृत्य",
          "कहानियाँ व खेल",
          "सीमित सीटें"
        ],
        "cta": "अभी रजिस्टर करें",
        "caption": "वेल्लोरा में समर कैंप {camp}! ☀️\nचित्रकला, हस्तकला, संगीत, नृत्य, कहानियाँ और खेल।\nसीमित सीटें। कॉल या व्हाट्सऐप: 97629 53034, या रजिस्टर करें: {link}"
      }
    }
  },
  {
    "key": "annual-day",
    "name": "Annual Day invitation",
    "emoji": "🎭",
    "theme": "berry",
    "decoration": "stars",
    "photo": null,
    "qr": false,
    "text": {
      "en": {
        "headline": "Annual Day {yr}",
        "tagline": "An evening of songs, dance and smiles by our little stars",
        "points": [
          "Date: ______",
          "Time: ______",
          "Venue: ______"
        ],
        "cta": "You're invited!",
        "caption": "You're invited to Vellora's Annual Day {yr}! 🎭 Come and cheer for our little stars.\nDate: ______ · Time: ______ · Venue: ______"
      },
      "mr": {
        "headline": "वार्षिक स्नेहसंमेलन {yr}",
        "tagline": "आमच्या छोट्या कलाकारांची गाणी, नृत्य आणि हसू",
        "points": [
          "दिनांक: ______",
          "वेळ: ______",
          "स्थळ: ______"
        ],
        "cta": "आग्रहाचे निमंत्रण",
        "caption": "वेल्लोराच्या वार्षिक स्नेहसंमेलन {yr} साठी आग्रहाचे निमंत्रण! 🎭 आमच्या छोट्या कलाकारांचे कौतुक करायला नक्की या.\nदिनांक: ______ · वेळ: ______ · स्थळ: ______"
      },
      "hi": {
        "headline": "वार्षिकोत्सव {yr}",
        "tagline": "हमारे नन्हे सितारों के गीत, नृत्य और मुस्कानें",
        "points": [
          "दिनांक: ______",
          "समय: ______",
          "स्थान: ______"
        ],
        "cta": "आप सादर आमंत्रित हैं",
        "caption": "वेल्लोरा के वार्षिकोत्सव {yr} में आप सादर आमंत्रित हैं! 🎭 हमारे नन्हे सितारों का उत्साह बढ़ाने ज़रूर आएँ।\nदिनांक: ______ · समय: ______ · स्थान: ______"
      }
    }
  },
  {
    "key": "diwali",
    "name": "Diwali",
    "emoji": "🪔",
    "theme": "festive",
    "decoration": "lights",
    "photo": null,
    "qr": false,
    "season": [
      10,
      11
    ],
    "text": {
      "en": {
        "headline": "Happy Diwali!",
        "tagline": "May your home be filled with light, joy and sweet smiles",
        "points": [],
        "cta": "",
        "caption": "Wishing all our Vellora families a bright, safe and joyful Diwali! 🪔"
      },
      "mr": {
        "headline": "दिवाळीच्या हार्दिक शुभेच्छा!",
        "tagline": "तुमचे घर प्रकाश, आनंद आणि गोड हास्याने उजळून निघो",
        "points": [],
        "cta": "",
        "caption": "सर्व वेल्लोरा कुटुंबियांना प्रकाशमय, सुरक्षित आणि आनंदी दिवाळीच्या हार्दिक शुभेच्छा! 🪔"
      },
      "hi": {
        "headline": "दीपावली की हार्दिक शुभकामनाएँ!",
        "tagline": "आपका घर रोशनी, खुशियों और मीठी मुस्कानों से भर जाए",
        "points": [],
        "cta": "",
        "caption": "सभी वेल्लोरा परिवारों को रोशन, सुरक्षित और खुशियों भरी दीपावली की शुभकामनाएँ! 🪔"
      }
    }
  },
  {
    "key": "christmas",
    "name": "Christmas",
    "emoji": "🎄",
    "theme": "night",
    "decoration": "snow",
    "photo": null,
    "qr": false,
    "on": "12-25",
    "text": {
      "en": {
        "headline": "Merry Christmas!",
        "tagline": "Wishing you a season full of joy, love and little surprises",
        "points": [],
        "cta": "",
        "caption": "Merry Christmas from all of us at Vellora! 🎄 May your holidays be full of joy and love."
      },
      "mr": {
        "headline": "नाताळच्या हार्दिक शुभेच्छा!",
        "tagline": "आनंद, प्रेम आणि छोट्या छोट्या आश्चर्यांनी भरलेला सण",
        "points": [],
        "cta": "",
        "caption": "वेल्लोरा परिवाराकडून नाताळच्या हार्दिक शुभेच्छा! 🎄"
      },
      "hi": {
        "headline": "क्रिसमस की हार्दिक शुभकामनाएँ!",
        "tagline": "खुशियों, प्यार और छोटे-छोटे सरप्राइज़ से भरा त्योहार",
        "points": [],
        "cta": "",
        "caption": "वेल्लोरा परिवार की ओर से क्रिसमस की हार्दिक शुभकामनाएँ! 🎄"
      }
    }
  },
  {
    "key": "new-year",
    "name": "New Year",
    "emoji": "🎉",
    "theme": "night",
    "decoration": "stars",
    "photo": null,
    "qr": false,
    "on": "01-01",
    "text": {
      "en": {
        "headline": "Happy New Year {ny}!",
        "tagline": "New friends, new learning, new adventures",
        "points": [],
        "cta": "",
        "caption": "Happy New Year {ny} from Vellora! 🎉 Here's to a year of new friends, new learning and new adventures."
      },
      "mr": {
        "headline": "नववर्ष {ny} च्या हार्दिक शुभेच्छा!",
        "tagline": "नवे मित्र, नवे शिक्षण, नवे साहस",
        "points": [],
        "cta": "",
        "caption": "वेल्लोराकडून नववर्ष {ny} च्या हार्दिक शुभेच्छा! 🎉 नवे मित्र, नवे शिक्षण आणि नवे साहस."
      },
      "hi": {
        "headline": "नव वर्ष {ny} की हार्दिक शुभकामनाएँ!",
        "tagline": "नए दोस्त, नई सीख, नए रोमांच",
        "points": [],
        "cta": "",
        "caption": "वेल्लोरा की ओर से नव वर्ष {ny} की हार्दिक शुभकामनाएँ! 🎉 नए दोस्त, नई सीख और नए रोमांच।"
      }
    }
  },
  {
    "key": "sankranti",
    "name": "Makar Sankranti",
    "emoji": "🪁",
    "theme": "sunshine",
    "decoration": "kites",
    "photo": null,
    "qr": false,
    "on": "01-14",
    "text": {
      "en": {
        "headline": "Happy Makar Sankranti!",
        "tagline": "Til-gul ghya, god god bola!",
        "points": [],
        "cta": "",
        "caption": "Happy Makar Sankranti! 🪁 Til-gul ghya, god god bola!"
      },
      "mr": {
        "headline": "मकर संक्रांतीच्या हार्दिक शुभेच्छा!",
        "tagline": "तिळगूळ घ्या, गोड गोड बोला!",
        "points": [],
        "cta": "",
        "caption": "मकर संक्रांतीच्या हार्दिक शुभेच्छा! 🪁 तिळगूळ घ्या, गोड गोड बोला!"
      },
      "hi": {
        "headline": "मकर संक्रांति की हार्दिक शुभकामनाएँ!",
        "tagline": "पतंग की तरह ऊँचे उड़ें, मिठास बाँटें",
        "points": [],
        "cta": "",
        "caption": "मकर संक्रांति की हार्दिक शुभकामनाएँ! 🪁 पतंग की तरह ऊँचे उड़ें और मिठास बाँटें।"
      }
    }
  },
  {
    "key": "republic-day",
    "name": "Republic Day",
    "emoji": "",
    "theme": "sky",
    "decoration": "flags",
    "photo": null,
    "qr": false,
    "on": "01-26",
    "text": {
      "en": {
        "headline": "Happy Republic Day",
        "tagline": "Proud to be Indian · 26 January",
        "points": [],
        "cta": "",
        "caption": "Happy Republic Day! Our little citizens are proud to be Indian. 🇮🇳"
      },
      "mr": {
        "headline": "प्रजासत्ताक दिनाच्या हार्दिक शुभेच्छा!",
        "tagline": "भारतीय असल्याचा अभिमान · 26 जानेवारी",
        "points": [],
        "cta": "",
        "caption": "प्रजासत्ताक दिनाच्या हार्दिक शुभेच्छा! 🇮🇳"
      },
      "hi": {
        "headline": "गणतंत्र दिवस की हार्दिक शुभकामनाएँ!",
        "tagline": "भारतीय होने पर गर्व · 26 जनवरी",
        "points": [],
        "cta": "",
        "caption": "गणतंत्र दिवस की हार्दिक शुभकामनाएँ! 🇮🇳"
      }
    }
  },
  {
    "key": "independence-day",
    "name": "Independence Day",
    "emoji": "",
    "theme": "leaf",
    "decoration": "flags",
    "photo": null,
    "qr": false,
    "on": "08-15",
    "text": {
      "en": {
        "headline": "Happy Independence Day",
        "tagline": "Little hearts, big dreams for India · 15 August",
        "points": [],
        "cta": "",
        "caption": "Happy Independence Day! Little hearts, big dreams for India. 🇮🇳"
      },
      "mr": {
        "headline": "स्वातंत्र्य दिनाच्या हार्दिक शुभेच्छा!",
        "tagline": "छोटी मने, भारतासाठी मोठी स्वप्ने · 15 ऑगस्ट",
        "points": [],
        "cta": "",
        "caption": "स्वातंत्र्य दिनाच्या हार्दिक शुभेच्छा! 🇮🇳"
      },
      "hi": {
        "headline": "स्वतंत्रता दिवस की हार्दिक शुभकामनाएँ!",
        "tagline": "नन्हे दिल, भारत के लिए बड़े सपने · 15 अगस्त",
        "points": [],
        "cta": "",
        "caption": "स्वतंत्रता दिवस की हार्दिक शुभकामनाएँ! 🇮🇳"
      }
    }
  },
  {
    "key": "ganesh",
    "name": "Ganeshotsav",
    "emoji": "🌺",
    "theme": "sunshine",
    "decoration": "flowers",
    "photo": null,
    "qr": false,
    "season": [
      8,
      9
    ],
    "text": {
      "en": {
        "headline": "Ganpati Bappa Morya!",
        "tagline": "Wishing you a joyful Ganeshotsav",
        "points": [],
        "cta": "",
        "caption": "Ganpati Bappa Morya! 🌺 Wishing all our families a joyful Ganeshotsav."
      },
      "mr": {
        "headline": "गणपती बाप्पा मोरया!",
        "tagline": "गणेशोत्सवाच्या हार्दिक शुभेच्छा",
        "points": [],
        "cta": "",
        "caption": "गणपती बाप्पा मोरया! 🌺 सर्व कुटुंबियांना गणेशोत्सवाच्या हार्दिक शुभेच्छा."
      },
      "hi": {
        "headline": "गणपति बप्पा मोरया!",
        "tagline": "गणेशोत्सव की हार्दिक शुभकामनाएँ",
        "points": [],
        "cta": "",
        "caption": "गणपति बप्पा मोरया! 🌺 सभी परिवारों को गणेशोत्सव की हार्दिक शुभकामनाएँ।"
      }
    }
  },
  {
    "key": "holi",
    "name": "Holi",
    "emoji": "🎨",
    "theme": "berry",
    "decoration": "colors",
    "photo": null,
    "qr": false,
    "season": [
      2,
      3
    ],
    "text": {
      "en": {
        "headline": "Happy Holi!",
        "tagline": "Let's colour the world with joy",
        "points": [],
        "cta": "",
        "caption": "Happy Holi from Vellora! 🎨 Play safe and colour the world with joy."
      },
      "mr": {
        "headline": "होळीच्या रंगीबेरंगी शुभेच्छा!",
        "tagline": "आनंदाच्या रंगांनी जग रंगवूया",
        "points": [],
        "cta": "",
        "caption": "वेल्लोराकडून होळीच्या रंगीबेरंगी शुभेच्छा! 🎨 सुरक्षित खेळा आणि आनंदाच्या रंगांनी जग रंगवा."
      },
      "hi": {
        "headline": "होली की रंग-बिरंगी शुभकामनाएँ!",
        "tagline": "खुशियों के रंगों से दुनिया रंग दें",
        "points": [],
        "cta": "",
        "caption": "वेल्लोरा की ओर से होली की रंग-बिरंगी शुभकामनाएँ! 🎨 सुरक्षित खेलें और खुशियों के रंग बिखेरें।"
      }
    }
  },
  {
    "key": "childrens-day",
    "name": "Children's Day",
    "emoji": "🎈",
    "theme": "rose",
    "decoration": "balloons",
    "photo": null,
    "qr": false,
    "on": "11-14",
    "text": {
      "en": {
        "headline": "Happy Children's Day!",
        "tagline": "Every child is a little star",
        "points": [],
        "cta": "",
        "caption": "Happy Children's Day to every little star! 🎈"
      },
      "mr": {
        "headline": "बालदिनाच्या हार्दिक शुभेच्छा!",
        "tagline": "प्रत्येक मूल एक छोटासा तारा आहे",
        "points": [],
        "cta": "",
        "caption": "प्रत्येक छोट्या ताऱ्याला बालदिनाच्या हार्दिक शुभेच्छा! 🎈"
      },
      "hi": {
        "headline": "बाल दिवस की हार्दिक शुभकामनाएँ!",
        "tagline": "हर बच्चा एक नन्हा सितारा है",
        "points": [],
        "cta": "",
        "caption": "हर नन्हे सितारे को बाल दिवस की हार्दिक शुभकामनाएँ! 🎈"
      }
    }
  },
  {
    "key": "custom",
    "name": "Blank poster",
    "emoji": "🐘",
    "theme": "sky",
    "decoration": "confetti",
    "photo": null,
    "qr": true,
    "text": {
      "en": {
        "headline": "Your headline here",
        "tagline": "One short line about your message",
        "points": [],
        "cta": "Enquire today",
        "caption": "Write your post here. Call or WhatsApp 97629 53034, or enquire: {link}"
      },
      "mr": {
        "headline": "तुमचे शीर्षक येथे",
        "tagline": "तुमच्या संदेशाबद्दल एक छोटी ओळ",
        "points": [],
        "cta": "आजच चौकशी करा",
        "caption": "तुमचा संदेश येथे लिहा. कॉल किंवा व्हॉट्सॲप: 97629 53034, किंवा चौकशी: {link}"
      },
      "hi": {
        "headline": "आपका शीर्षक यहाँ",
        "tagline": "आपके संदेश के बारे में एक छोटी पंक्ति",
        "points": [],
        "cta": "आज ही पूछताछ करें",
        "caption": "अपना संदेश यहाँ लिखें। कॉल या व्हाट्सऐप: 97629 53034, या पूछताछ: {link}"
      }
    }
  }
];

const THEMES = {
  "sky": {
    "name": "Sky",
    "background": [
      "#DBEFFF",
      "#FFF6D6"
    ],
    "ink": "#0B3B6F",
    "sub": "#33507A",
    "accent": "#2F6CE5",
    "accent2": "#F59E0B",
    "chip": "rgba(255,255,255,0.88)",
    "dark": false
  },
  "sunshine": {
    "name": "Sunshine",
    "background": [
      "#FFF3C4",
      "#FFD9B8"
    ],
    "ink": "#6B2A08",
    "sub": "#8A4A1C",
    "accent": "#EA580C",
    "accent2": "#2F6CE5",
    "chip": "rgba(255,255,255,0.85)",
    "dark": false
  },
  "leaf": {
    "name": "Leaf",
    "background": [
      "#DCF7E3",
      "#FFF8E1"
    ],
    "ink": "#14532D",
    "sub": "#2F6B45",
    "accent": "#16A34A",
    "accent2": "#F59E0B",
    "chip": "rgba(255,255,255,0.88)",
    "dark": false
  },
  "berry": {
    "name": "Berry",
    "background": [
      "#F1E6FF",
      "#FFE3F1"
    ],
    "ink": "#4C1D95",
    "sub": "#6B3FA0",
    "accent": "#9333EA",
    "accent2": "#EC4899",
    "chip": "rgba(255,255,255,0.85)",
    "dark": false
  },
  "rose": {
    "name": "Rose",
    "background": [
      "#FFE4E8",
      "#FFF4E6"
    ],
    "ink": "#831843",
    "sub": "#9D3B62",
    "accent": "#E11D48",
    "accent2": "#F59E0B",
    "chip": "rgba(255,255,255,0.85)",
    "dark": false
  },
  "ocean": {
    "name": "Ocean",
    "background": [
      "#CCF5EE",
      "#E0F0FF"
    ],
    "ink": "#134E4A",
    "sub": "#2C6A66",
    "accent": "#0D9488",
    "accent2": "#F59E0B",
    "chip": "rgba(255,255,255,0.88)",
    "dark": false
  },
  "festive": {
    "name": "Festive",
    "background": [
      "#6B1035",
      "#2A0717"
    ],
    "ink": "#FFF4D6",
    "sub": "#FBD38D",
    "accent": "#F59E0B",
    "accent2": "#FDE047",
    "chip": "rgba(255,255,255,0.13)",
    "dark": true
  },
  "night": {
    "name": "Night",
    "background": [
      "#163172",
      "#0B1636"
    ],
    "ink": "#FFFFFF",
    "sub": "#C7D7FF",
    "accent": "#FACC15",
    "accent2": "#F472B6",
    "chip": "rgba(255,255,255,0.13)",
    "dark": true
  }
};

const CONTACT_LABEL = {"en":"Call / WhatsApp","mr":"संपर्क","hi":"संपर्क करें"};
const SCAN_LABEL = {"en":"Scan to enquire","mr":"स्कॅन करा","hi":"स्कैन करें"};
const TEAM_LINE = {"en":"\n— Team Vellora English Medium Preschool","mr":"\n— टीम वेल्लोरा इंग्लिश मीडियम प्रीस्कूल","hi":"\n— टीम वेल्लोरा इंग्लिश मीडियम प्रीस्कूल"};
const HASHTAGS = "\n\n#VelloraPreschool #Preschool #Hadapsar #Pune";

const pad2 = (value) => String(value % 100).padStart(2, "0");

// The year words for a date (the website's Marketing Studio does the same).
function yearWords(now = new Date()) {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  return {
    year: month >= 6 ? `${year + 1}–${pad2(year + 2)}` : `${year}–${pad2(year + 1)}`,
    yr: month >= 6 ? `${year}–${pad2(year + 1)}` : `${year - 1}–${pad2(year)}`,
    camp: String(month <= 5 ? year : year + 1),
    ny: String(month === 12 ? year + 1 : year),
  };
}

const fillYears = (value, words) => String(value || "").replace(/\{(year|yr|camp|ny)\}/g, (match, key) => words[key]);

// The templates with the year words filled in, for the app.
function forApp(now = new Date()) {
  const words = yearWords(now);
  return TEMPLATES.map((template) => ({
    ...template,
    text: Object.fromEntries(Object.entries(template.text).map(([language, text]) => [language, {
      headline: fillYears(text.headline, words),
      tagline: fillYears(text.tagline, words),
      points: text.points.map((point) => fillYears(point, words)),
      cta: fillYears(text.cta, words),
      caption: fillYears(text.caption, words),
    }])),
  }));
}

module.exports = { TEMPLATES, THEMES, CONTACT_LABEL, SCAN_LABEL, TEAM_LINE, HASHTAGS, yearWords, fillYears, forApp };
