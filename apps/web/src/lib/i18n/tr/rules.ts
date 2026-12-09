/*
 * Text the analysis engine's rules carry: names, descriptions, threshold explanations, units and
 * remediation steps. The engine writes them in English; they are translated when shown.
 * `tests/issue-text.test.ts` fails when a rule gains a string that has no entry here.
 */
export const rules: Record<string, string> = {
  // Units
  paths: 'yol',
  levels: 'seviye',
  parameters: 'parametre',
  operators: 'operatör',
  lines: 'satır',
  'code lines': 'kod satırı',
  methods: 'metot',
  modules: 'modül',
  tokens: 'simge',
  numbers: 'sayı',

  // complexity/high-cyclomatic
  'High cyclomatic complexity': 'Yüksek döngüsel karmaşıklık',
  'A function has more independent paths than its limit. Each path needs its own test, and readers have to hold all of them in mind.':
    'Bir fonksiyonun bağımsız yol sayısı sınırını aşıyor. Her yol ayrı bir test gerektirir ve okuyanın hepsini aklında tutması gerekir.',
  'Reported when the cyclomatic complexity is above this.': 'Döngüsel karmaşıklık bu değerin üzerindeyse bildirilir.',
  'Rated critical when the cyclomatic complexity is above this.': 'Döngüsel karmaşıklık bu değerin üzerindeyse kritik olarak derecelendirilir.',
  'Split the function into smaller functions with one responsibility each.': 'Fonksiyonu, her biri tek bir sorumluluk taşıyan daha küçük fonksiyonlara bölün.',
  'Move complicated conditions into named helper functions.': 'Karmaşık koşulları adlandırılmış yardımcı fonksiyonlara taşıyın.',
  'Return early (guard clauses) instead of nesting conditions.': 'Koşulları iç içe yazmak yerine erken dönün (koruma koşulları).',
  'Replace long if/else or switch chains with a lookup table where the branches only differ in data.':
    'Dalların yalnızca veride farklılaştığı uzun if/else veya switch zincirlerini bir arama tablosuyla değiştirin.',

  // complexity/deep-nesting
  'Control structures are nested deeper than the limit. Every level adds a condition the reader must remember.':
    'Kontrol yapıları sınırdan daha derin iç içe geçmiş. Her seviye, okuyanın aklında tutması gereken bir koşul ekler.',
  'Reported when if, loop, switch and try blocks are nested deeper than this.': 'if, döngü, switch ve try blokları bu değerden daha derin iç içe geçtiğinde bildirilir.',
  'Invert conditions and return early so the main path is not indented.': 'Koşulları tersine çevirip erken dönün; böylece ana akış girintili olmaz.',
  'Extract the body of an inner loop or branch into its own function.': 'İçteki döngünün veya dalın gövdesini ayrı bir fonksiyona çıkarın.',
  'Combine nested conditions that guard the same statement.': 'Aynı ifadeyi koruyan iç içe koşulları birleştirin.',

  // complexity/excessive-parameters
  'A function takes more parameters than the limit. Long parameter lists are easy to call wrongly and usually hide a missing object.':
    'Bir fonksiyon sınırdan fazla parametre alıyor. Uzun parametre listeleri yanlış çağrılmaya açıktır ve çoğunlukla eksik bir nesneye işaret eder.',
  'Reported when a function declares more parameters than this.': 'Bir fonksiyon bu değerden fazla parametre tanımladığında bildirilir.',
  'Group parameters that travel together into one options object or type.': 'Birlikte dolaşan parametreleri tek bir seçenek nesnesinde veya tipte toplayın.',
  'Split the function if some parameters are only used by part of it.': 'Bazı parametreler fonksiyonun yalnızca bir bölümünde kullanılıyorsa fonksiyonu bölün.',
  'Replace boolean flag parameters with separate, clearly named functions.': 'Boolean bayrak parametrelerini, adı açık ayrı fonksiyonlarla değiştirin.',

  // complexity/complex-condition
  'Complex conditional logic': 'Karmaşık koşul mantığı',
  'One condition combines more logical operators than the limit, so its outcome is hard to predict and to cover with tests.':
    'Tek bir koşul sınırdan fazla mantıksal operatör içeriyor; bu yüzden sonucunu öngörmek ve testlerle kapsamak zor.',
  'Reported when a single condition contains more &&, || and ?? operators than this.': 'Tek bir koşul bu değerden fazla &&, || ve ?? operatörü içerdiğinde bildirilir.',
  'Give each part of the condition a name: assign it to a well-named constant or extract a predicate function.':
    'Koşulun her parçasına bir ad verin: iyi adlandırılmış bir sabite atayın veya bir doğrulama fonksiyonuna çıkarın.',
  'Handle special cases first with early returns so the remaining condition is short.': 'Özel durumları önce erken dönüşlerle ele alın; böylece kalan koşul kısalır.',
  'Check whether some operands always occur together and belong in one helper.': 'Bazı işlenenlerin hep birlikte geçip geçmediğine ve tek bir yardımcıya ait olup olmadığına bakın.',

  // maintainability/long-function
  'Long function': 'Uzun fonksiyon',
  'A function spans more lines than its limit. Long functions usually do several things and are hard to name, test and review.':
    'Bir fonksiyon sınırından fazla satır kaplıyor. Uzun fonksiyonlar genellikle birden çok iş yapar; adlandırmak, test etmek ve incelemek zordur.',
  'Reported when the function is longer than this.': 'Fonksiyon bu değerden uzunsa bildirilir.',
  'Rated high when the function is longer than this.': 'Fonksiyon bu değerden uzunsa yüksek olarak derecelendirilir.',
  'Extract each step of the function into a function named after what it does.': 'Fonksiyonun her adımını, yaptığı işin adını taşıyan bir fonksiyona çıkarın.',
  'Separate setup, the core work and result formatting.': 'Hazırlığı, asıl işi ve sonucun biçimlendirilmesini birbirinden ayırın.',
  'Move inline callbacks and nested functions out to the module or class level.': 'Satır içi geri çağrıları ve iç içe fonksiyonları modül veya sınıf düzeyine taşıyın.',

  // maintainability/large-file
  'Large source file': 'Büyük kaynak dosyası',
  'A file has more lines of code than the limit. Large files collect unrelated responsibilities and cause merge conflicts.':
    'Bir dosyada sınırdan fazla kod satırı var. Büyük dosyalar ilgisiz sorumlulukları bir araya toplar ve birleştirme çakışmalarına yol açar.',
  'Reported when the file has more code lines than this (blank and comment-only lines are not counted).':
    'Dosyada bu değerden fazla kod satırı varsa bildirilir (boş satırlar ve yalnızca yorum içeren satırlar sayılmaz).',
  'Rated medium when the file has more code lines than this.': 'Dosyada bu değerden fazla kod satırı varsa orta olarak derecelendirilir.',
  "Group the file's functions by what they work on and move each group to its own module.": 'Dosyadaki fonksiyonları üzerinde çalıştıkları şeye göre gruplayın ve her grubu kendi modülüne taşıyın.',
  'Move types, constants and helpers that other files also need into shared modules.': 'Başka dosyaların da ihtiyaç duyduğu tipleri, sabitleri ve yardımcıları ortak modüllere taşıyın.',
  'Keep one main concept per file and re-export from an index if callers need a single entry point.':
    'Her dosyada tek bir ana kavram tutun; çağıranlar tek bir giriş noktasına ihtiyaç duyuyorsa bir index dosyasından yeniden dışa aktarın.',

  // maintainability/large-class
  'Large class': 'Büyük sınıf',
  'A class is longer or has more methods than its limits, which usually means it has more than one responsibility.':
    'Bir sınıf sınırlarından daha uzun veya daha fazla metoda sahip; bu genellikle birden fazla sorumluluğu olduğu anlamına gelir.',
  'Reported when the class spans more lines than this.': 'Sınıf bu değerden fazla satır kaplıyorsa bildirilir.',
  'Reported when the class has more methods than this.': 'Sınıfta bu değerden fazla metot varsa bildirilir.',
  'Look for groups of methods that use the same fields and extract each group into its own class.': 'Aynı alanları kullanan metot gruplarını bulun ve her grubu kendi sınıfına çıkarın.',
  "Move behaviour that only reads another object's data next to that data.": 'Yalnızca başka bir nesnenin verisini okuyan davranışı o verinin yanına taşıyın.',
  'Replace inheritance-for-reuse with small collaborating objects.': 'Yeniden kullanım için yapılan kalıtımı, birlikte çalışan küçük nesnelerle değiştirin.',

  // maintainability/high-fan-out
  'High coupling (many imports)': 'Yüksek bağımlılık (çok sayıda içe aktarım)',
  'A file imports more distinct modules than the limit. It changes whenever any of them does and is hard to test in isolation.':
    'Bir dosya sınırdan fazla farklı modülü içe aktarıyor. Bunlardan herhangi biri değiştiğinde o da değişir ve tek başına test edilmesi zordur.',
  'Reported when the file imports or requires more distinct modules than this.': 'Dosya bu değerden fazla farklı modülü içe aktardığında (import veya require) bildirilir.',
  'Check whether the file mixes several concerns that each use a few of the imports, and split along those lines.':
    'Dosyanın, her biri içe aktarımların birkaçını kullanan farklı konuları karıştırıp karıştırmadığına bakın ve dosyayı bu çizgilerden bölün.',
  'Depend on one facade module instead of many modules of the same package or folder.': 'Aynı paketin veya klasörün birçok modülü yerine tek bir cephe (facade) modülüne bağımlı olun.',
  'Pass collaborators in as arguments where that makes the file easier to test.': 'Dosyanın test edilmesini kolaylaştırdığı yerlerde bağımlılıkları argüman olarak geçirin.',

  // duplication/duplicate-function
  'Duplicate function': 'Yinelenen fonksiyon',
  'Two or more functions have the same body apart from names and literal values. A fix or change has to be made in every copy.':
    'İki veya daha fazla fonksiyonun gövdesi, adlar ve sabit değerler dışında aynı. Bir düzeltme veya değişiklik her kopyada ayrı ayrı yapılmak zorunda.',
  'Function bodies with fewer tokens than this are not compared.': 'Bu değerden az simge içeren fonksiyon gövdeleri karşılaştırılmaz.',
  'Functions shorter than this are not compared.': 'Bu değerden kısa fonksiyonlar karşılaştırılmaz.',
  'Keep one implementation and call it from the other places, passing what differs as arguments.': 'Tek bir uygulama bırakın ve diğer yerlerden onu çağırın; farklılaşan kısımları argüman olarak geçirin.',
  'If the copies live in different modules, move the shared function to a module both can import.': 'Kopyalar farklı modüllerdeyse ortak fonksiyonu ikisinin de içe aktarabileceği bir modüle taşıyın.',
  'If the copies are meant to diverge, say so in a comment so the duplication is a recorded decision.':
    'Kopyaların zamanla ayrışması amaçlanıyorsa bunu bir yorumda belirtin; böylece tekrar, kayda geçmiş bir karar olur.',

  // smell/god-class
  'God class': 'Tanrı sınıfı',
  'A class has many methods, a high total complexity and many lines at the same time, so it likely centralizes work that belongs to several classes.':
    'Bir sınıf aynı anda çok sayıda metoda, yüksek toplam karmaşıklığa ve çok sayıda satıra sahip; büyük olasılıkla birkaç sınıfa ait işi tek yerde topluyor.',
  'The class must have more methods than this.': 'Sınıfta bu değerden fazla metot olmalıdır.',
  'The summed cyclomatic complexity of its methods must be above this.': 'Metotlarının toplam döngüsel karmaşıklığı bu değerin üzerinde olmalıdır.',
  'The class must span more lines than this.': 'Sınıf bu değerden fazla satır kaplamalıdır.',
  'List the responsibilities the class has and give each one its own class.': 'Sınıfın sorumluluklarını listeleyin ve her birine kendi sınıfını verin.',
  'Start with the methods that share the fewest fields with the rest: they are the easiest to move.': 'Diğerleriyle en az alanı paylaşan metotlardan başlayın: taşıması en kolay olanlar bunlardır.',
  'Keep the original class as a thin coordinator while callers migrate.': 'Çağıranlar geçiş yaparken özgün sınıfı ince bir koordinatör olarak tutun.',

  // smell/magic-numbers
  'Magic numbers': 'Sihirli sayılar',
  'A function uses several unnamed numeric literals in its logic. The reader cannot tell what they mean or whether two equal numbers are related.':
    'Bir fonksiyon mantığında birden çok adsız sayısal değer kullanıyor. Okuyan, bunların ne anlama geldiğini veya eşit iki sayının ilişkili olup olmadığını anlayamaz.',
  'Reported when a function contains more unnamed numeric literals than this.': 'Bir fonksiyon bu değerden fazla adsız sayısal değer içerdiğinde bildirilir.',
  'Give each number a named constant that says what it stands for.': 'Her sayıya, neyi temsil ettiğini söyleyen adlandırılmış bir sabit verin.',
  'Put related numbers (limits, sizes, timeouts) in one configuration object.': 'İlişkili sayıları (sınırlar, boyutlar, zaman aşımları) tek bir yapılandırma nesnesinde toplayın.',
  'Derive numbers from each other where one follows from another, instead of repeating them.': 'Bir sayı diğerinden türüyorsa sayıları tekrarlamak yerine birbirinden türetin.',

  // dead-code/unreachable
  'Unreachable code': 'Ulaşılamayan kod',
  'Statements follow an unconditional exit in the same block and can never run.': 'İfadeler aynı bloktaki koşulsuz bir çıkıştan sonra geliyor ve hiçbir zaman çalışamaz.',
  'Delete the statements, or move them before the exit if they were meant to run.': 'İfadeleri silin; çalışmaları amaçlanmışsa çıkıştan önceye taşıyın.',
  'If the early exit is a temporary debugging aid, remove it instead.': 'Erken çıkış geçici bir hata ayıklama yardımıysa onun yerine çıkışı kaldırın.',

  // dead-code/unused-import
  'Unused import': 'Kullanılmayan içe aktarım',
  'A name is imported but never used in the file. Unused imports mislead readers about dependencies and can keep dead modules alive.':
    'Bir ad içe aktarılmış ancak dosyada hiç kullanılmıyor. Kullanılmayan içe aktarımlar bağımlılıklar konusunda okuyanı yanıltır ve ölü modülleri ayakta tutabilir.',
  'Remove the import.': 'İçe aktarımı kaldırın.',
  'If the module is imported for its side effects, write it as a bare import (import "module") so that is clear.':
    'Modül yan etkileri için içe aktarılıyorsa bunu açıkça göstermek için yalın içe aktarım olarak yazın (import "module").',

  // dead-code/unused-variable
  'Unused variable': 'Kullanılmayan değişken',
  'A local variable is declared but never read or written afterwards. It is leftover code, or the sign of a forgotten step.':
    'Yerel bir değişken tanımlanmış ancak sonrasında hiç okunmuyor veya yazılmıyor. Ya artık kod ya da unutulmuş bir adımın işareti.',
  'Remove the declaration, keeping its initializer only if it has a needed side effect.': 'Tanımı kaldırın; başlangıç ifadesini yalnızca gerekli bir yan etkisi varsa tutun.',
  'If the value was meant to be used, check whether a step of the function is missing.': 'Değerin kullanılması amaçlanmışsa fonksiyonun bir adımının eksik olup olmadığını kontrol edin.',
  'Prefix the name with an underscore if it must exist but is intentionally unused.': 'Var olması gerekiyor ama bilerek kullanılmıyorsa adın başına alt çizgi ekleyin.',

  // maintainability/todo-marker
  'TODO, FIXME and HACK markers': 'TODO, FIXME ve HACK işaretleri',
  'A comment marks unfinished work or a known shortcut. Markers are debt the authors recorded themselves.':
    'Bir yorum, bitmemiş bir işi veya bilinen bir kestirmeyi işaretliyor. Bu işaretler, yazarların kendi kaydettiği borçtur.',
  'Do the work the marker describes, or delete the marker if it is no longer true.': 'İşaretin tarif ettiği işi yapın; artık geçerli değilse işareti silin.',
  'If it has to wait, move it to the issue tracker and reference the ticket in the comment.': 'Beklemesi gerekiyorsa iş takip sistemine taşıyın ve yorumda ilgili kayda atıf yapın.',
  "Code built from strings": "Metinden oluşturulan kod",
  "eval, new Function and string arguments to setTimeout or setInterval run text as code. Code that runs text can be made to run an attacker’s code.": "eval, new Function ve setTimeout ya da setInterval’a verilen metin argümanları, metni kod olarak çalıştırır. Metni çalıştıran kod, bir saldırganın kodunu çalıştırmaya zorlanabilir.",
  "Replace the string with real code: a function, a lookup table or JSON.parse for data.": "Metni gerçek kodla değiştirin: bir fonksiyon, bir eşleme tablosu veya veri için JSON.parse.",
  "Pass a function, not a string, to setTimeout and setInterval.": "setTimeout ve setInterval’a metin değil fonksiyon verin.",
  "If code must be generated, never include user input in it.": "Kod üretmek zorunluysa içine asla kullanıcı girdisi koymayın.",
  "Shell command built at run time": "Çalışma anında oluşturulan kabuk komutu",
  "child_process.exec and execSync run their command in a shell. A command that is not a fixed string can be extended with commands of an attacker’s choosing.": "child_process.exec ve execSync komutlarını bir kabukta çalıştırır. Sabit bir metin olmayan komuta, saldırganın seçtiği komutlar eklenebilir.",
  "Use execFile or spawn with the program and its arguments as an array, without a shell.": "Kabuk kullanmadan, programı ve argümanlarını dizi olarak veren execFile veya spawn kullanın.",
  "Validate every value that becomes part of a command against a list of allowed values.": "Komutun parçası olan her değeri izin verilen değerler listesine göre doğrulayın.",
  "SQL built from strings": "Metin birleştirerek oluşturulan SQL",
  "SQL text assembled with template substitutions or string concatenation is not escaped. A value inserted this way can change what the query does.": "Şablon yerleştirmeleri veya metin birleştirme ile oluşturulan SQL metni kaçışlanmaz. Bu şekilde eklenen bir değer sorgunun yaptığı işi değiştirebilir.",
  "Pass values as query parameters (placeholders such as $1 or ?) instead of putting them in the SQL text.": "Değerleri SQL metnine koymak yerine sorgu parametresi olarak ($1 veya ? gibi yer tutucularla) verin.",
  "Use the tagged template of your client (for example sql`…` or Prisma.sql), which escapes values.": "Değerleri kaçışlayan, istemcinizin etiketli şablonunu kullanın (örneğin sql`…` veya Prisma.sql).",
  "Allow only known column and table names when they have to be dynamic.": "Dinamik olmaları gerekiyorsa yalnızca bilinen sütun ve tablo adlarına izin verin.",
  "HTML inserted without escaping": "Kaçışlanmadan eklenen HTML",
  "innerHTML, outerHTML, document.write, insertAdjacentHTML and dangerouslySetInnerHTML insert their value as HTML. A value that contains user input can inject scripts (cross-site scripting).": "innerHTML, outerHTML, document.write, insertAdjacentHTML ve dangerouslySetInnerHTML değerlerini HTML olarak ekler. Kullanıcı girdisi içeren bir değer betik enjekte edebilir (siteler arası betik çalıştırma, XSS).",
  "Insert text with textContent, or let the framework render it, so it is escaped.": "Metni kaçışlanması için textContent ile ekleyin ya da çatının (framework) işlemesine bırakın.",
  "If HTML is required, sanitize it first with a maintained library such as DOMPurify.": "HTML gerekiyorsa önce DOMPurify gibi bakımı süren bir kütüphaneyle temizleyin.",
  "Weak cryptographic algorithm": "Zayıf kriptografik algoritma",
  "MD5, SHA-1, DES, RC4, ECB mode and crypto.createCipher are broken or misused easily. They must not protect passwords, signatures or confidential data.": "MD5, SHA-1, DES, RC4, ECB modu ve crypto.createCipher kırılmıştır veya kolayca yanlış kullanılır. Parolaları, imzaları veya gizli verileri korumak için kullanılmamalıdır.",
  "Hash with SHA-256 or stronger; store passwords with bcrypt, scrypt or Argon2.": "SHA-256 veya daha güçlü bir özet kullanın; parolaları bcrypt, scrypt veya Argon2 ile saklayın.",
  "Encrypt with AES-256-GCM through createCipheriv and a random IV for every message.": "createCipheriv ile AES-256-GCM kullanarak ve her mesaj için rastgele bir IV ile şifreleyin.",
  "A weak hash used only as a checksum for caching can stay; mark the issue as ignored with that reason.": "Yalnızca önbellek için sağlama toplamı olarak kullanılan zayıf bir özet kalabilir; sorunu bu gerekçeyle yok sayılmış olarak işaretleyin.",
  "TLS certificate verification disabled": "TLS sertifika doğrulaması kapalı",
  "rejectUnauthorized: false, strictSSL: false and NODE_TLS_REJECT_UNAUTHORIZED = 0 make connections accept any certificate.": "rejectUnauthorized: false, strictSSL: false ve NODE_TLS_REJECT_UNAUTHORIZED = 0, bağlantıların her sertifikayı kabul etmesine yol açar.",
  "Remove the setting so certificates are verified.": "Sertifikaların doğrulanması için bu ayarı kaldırın.",
  "For a private certificate authority, pass its certificate with the ca option instead.": "Özel bir sertifika otoritesi için bunun yerine sertifikasını ca seçeneğiyle verin.",
  "Secret in the source code": "Kaynak kodda gizli bilgi",
  "A string has the format of a known credential, or a fixed value is assigned to a name used for secrets. Secrets in source code are visible to everyone with access to the repository and stay in its history.": "Bir metin bilinen bir kimlik bilgisinin biçiminde ya da gizli bilgiler için kullanılan bir ada sabit bir değer atanmış. Kaynak koddaki gizli bilgiler depoya erişimi olan herkes tarafından görülür ve geçmişte kalır.",
  "Revoke the secret and create a new one: it is already in the repository history.": "Gizli bilgiyi iptal edip yenisini oluşturun: zaten depo geçmişinde yer alıyor.",
  "Read secrets from environment variables or a secret manager.": "Gizli bilgileri ortam değişkenlerinden veya bir gizli bilgi yöneticisinden okuyun.",
  "Add a secret scanner to the pipeline so new secrets are caught before they are pushed.": "Yeni gizli bilgilerin gönderilmeden yakalanması için hatta (pipeline) bir gizli bilgi tarayıcısı ekleyin.",
  "Predictable random values": "Tahmin edilebilir rastgele değerler",
  "Math.random is not cryptographically secure: its values can be predicted. It must not produce tokens, passwords, salts or other values that must not be guessed.": "Math.random kriptografik olarak güvenli değildir: değerleri tahmin edilebilir. Token, parola, tuz (salt) veya tahmin edilmemesi gereken başka değerler üretmek için kullanılmamalıdır.",
  "Use crypto.randomBytes, crypto.randomUUID or crypto.getRandomValues for values that must not be guessed.": "Tahmin edilmemesi gereken değerler için crypto.randomBytes, crypto.randomUUID veya crypto.getRandomValues kullanın.",
  "CORS allows every origin with credentials": "CORS, kimlik bilgileriyle birlikte her kaynağa izin veriyor",
  "A CORS configuration that accepts every origin and also allows credentials lets any website send requests with the user’s cookies and read the responses.": "Her kaynağı kabul eden ve kimlik bilgilerine de izin veren bir CORS yapılandırması, herhangi bir web sitesinin kullanıcının çerezleriyle istek göndermesine ve yanıtları okumasına olanak tanır.",
  "List the origins that may call the API instead of accepting all of them.": "Hepsini kabul etmek yerine API’yi çağırabilecek kaynakları listeleyin.",
  "Allow credentials only for those listed origins.": "Kimlik bilgilerine yalnızca listelenen bu kaynaklar için izin verin.",
};
