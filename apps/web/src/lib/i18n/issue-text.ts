import type { Locale } from './config';
import type { T } from './translate';

/*
 * Issue titles and descriptions are written by the analysis engine in English and stored that way,
 * so an analysis reads the same for everyone and can be searched. For other interface languages
 * they are translated when shown: each rule's sentence is recognised by its fixed words and
 * rebuilt around the measured values. A text no pattern recognises (an older rule version, a
 * custom rule) is shown as stored.
 */

type Pattern = readonly [RegExp, (...values: string[]) => string];

/** A measured value or limit: no spaces. */
const N = '(\\S+)';
/** A name from the analysed code: anything, including quotes. */
const NAME = '([\\s\\S]+)';
const sentence = (source: string) => new RegExp(`^${source}$`);

const TR_CONSTRUCT: Record<string, string> = {
  'if statement': 'if ifadesinin',
  'while loop': 'while döngüsünün',
  'do…while loop': 'do…while döngüsünün',
  'for loop': 'for döngüsünün',
  'conditional expression': 'koşullu ifadenin',
};

/** How a value passed to a security sink is built (security/* rules). */
const TR_BUILT: Record<string, string> = {
  'a template literal with substitutions': 'yerleştirme içeren bir şablon metniyle',
  'string concatenation': 'metin birleştirmeyle',
  'a value that is not a fixed string': 'sabit bir metin olmayan bir değerle',
  'a fixed string': 'sabit bir metinle',
};
const TR_BUILT_NOUN: Record<string, string> = {
  'a template literal with substitutions': 'yerleştirme içeren bir şablon metni',
  'string concatenation': 'metin birleştirme',
  'a value that is not a fixed string': 'sabit bir metin olmayan bir değer',
  'a fixed string': 'sabit bir metin',
};
const TR_HTML_VALUE: Record<string, string> = {
  'a template literal with substitutions': 'yerleştirme içeren bir şablon metni',
  'built by string concatenation': 'metin birleştirmeyle oluşturulmuş',
  'not a fixed string': 'sabit bir metin değil',
  'a fixed string': 'sabit bir metin',
};
const BUILT = `(${Object.keys(TR_BUILT).join('|')})`;
const built = (how: string) => TR_BUILT[how] ?? how;
const TR_SINK: Record<string, string> = { 'setTimeout() with a string': 'metin argümanlı setTimeout()', 'setInterval() with a string': 'metin argümanlı setInterval()' };
const sink = (name: string) => TR_SINK[name] ?? name;
const TR_SECRET: Record<string, string> = {
  'private key': 'özel anahtar',
  'AWS access key ID': 'AWS erişim anahtarı kimliği',
  'GitHub token': 'GitHub token’ı',
  'Slack token': 'Slack token’ı',
  'Stripe secret key': 'Stripe gizli anahtarı',
  'Google API key': 'Google API anahtarı',
};
const secret = (kind: string) => TR_SECRET[kind] ?? kind;
const SECRETS_VISIBLE = 'Kaynak koddaki gizli bilgiler depoya erişimi olan herkes tarafından görülür ve geçmişte kalır. Değer bu analiz tarafından saklanmaz.';

const TR_PATTERNS: readonly Pattern[] = [
  // complexity/complex-condition
  [sentence(`Condition combines ${N} logical operators`), (n) => `Koşul ${n} mantıksal operatör içeriyor`],
  [
    sentence(`The test of this (if statement|while loop|do…while loop|for loop|conditional expression) contains ${N} &&, \\|\\| or \\?\\? operators; the limit is ${N}\\.`),
    (construct, n, limit) => `Bu ${TR_CONSTRUCT[construct] ?? construct} koşulunda ${n} adet &&, || veya ?? operatörü var; sınır ${limit}.`,
  ],
  // complexity/deep-nesting
  [sentence(`Function "${NAME}" nests control structures ${N} levels deep`), (name, n) => `"${name}" fonksiyonunda kontrol yapıları ${n} seviye iç içe`],
  [
    sentence(`The deepest statement of the function is inside ${N} nested if, loop, switch or try blocks; the limit is ${N}\\.`),
    (n, limit) => `Fonksiyonun en derindeki ifadesi iç içe ${n} if, döngü, switch veya try bloğunun içinde; sınır ${limit}.`,
  ],
  // complexity/high-cyclomatic
  [sentence(`Function "${NAME}" has a cyclomatic complexity of ${N}`), (name, n) => `"${name}" fonksiyonunun döngüsel karmaşıklığı ${n}`],
  [
    sentence(`The function has ${N} independent paths; the limit is ${N}\\. Complexity counts 1 for the function plus 1 for each if, loop, case, catch, conditional expression and &&, \\|\\| or \\?\\? operator\\.`),
    (n, limit) => `Fonksiyonun ${n} bağımsız yolu var; sınır ${limit}. Karmaşıklık, fonksiyon için 1 ve her if, döngü, case, catch, koşullu ifade ile &&, || veya ?? operatörü için 1 sayılarak hesaplanır.`,
  ],
  // complexity/excessive-parameters
  [sentence(`Function "${NAME}" takes ${N} parameters`), (name, n) => `"${name}" fonksiyonu ${n} parametre alıyor`],
  [
    sentence(`The function declares ${N} parameters; the limit is ${N}\\. A destructured object counts as one parameter\\.`),
    (n, limit) => `Fonksiyon ${n} parametre tanımlıyor; sınır ${limit}. Parçalanarak alınan (destructured) bir nesne tek parametre sayılır.`,
  ],
  // smell/god-class
  [
    sentence(`Class "${NAME}" concentrates ${N} methods with a total complexity of ${N}`),
    (name, methods, complexity) => `"${name}" sınıfı, toplam karmaşıklığı ${complexity} olan ${methods} metot barındırıyor`,
  ],
  [
    sentence(`The class has ${N} methods \\(limit ${N}\\), a summed cyclomatic complexity of ${N} \\(limit ${N}\\) and ${N} lines \\(limit ${N}\\)\\. All three limits are exceeded\\.`),
    (methods, methodLimit, complexity, complexityLimit, lines, lineLimit) =>
      `Sınıfta ${methods} metot (sınır ${methodLimit}), toplam ${complexity} döngüsel karmaşıklık (sınır ${complexityLimit}) ve ${lines} satır (sınır ${lineLimit}) var. Üç sınır da aşılmış.`,
  ],
  // duplication/duplicate-function
  [sentence(`Function "${NAME}" is duplicated ${N} times?`), (name, n) => `"${name}" fonksiyonu ${n} kez tekrarlanıyor`],
  [
    sentence(`${N} functions in ${N} files? have the same body apart from names and literal values \\(${N} tokens, ${N} lines each; ${N} duplicated lines\\)\\.`),
    (copies, files, tokens, lines, duplicated) =>
      `${files} dosyadaki ${copies} fonksiyonun gövdesi, adlar ve sabit değerler dışında aynı (her biri ${tokens} simge, ${lines} satır; ${duplicated} yinelenen satır).`,
  ],
  // maintainability/long-function
  [sentence(`Function "${NAME}" is ${N} lines long`), (name, n) => `"${name}" fonksiyonu ${n} satır uzunluğunda`],
  [
    sentence(`The function spans ${N} lines from its first to its last token \\(blank and comment lines included\\); the limit is ${N}\\.`),
    (n, limit) => `Fonksiyon ilk simgesinden son simgesine kadar ${n} satır kaplıyor (boş satırlar ve yorum satırları dahil); sınır ${limit}.`,
  ],
  // maintainability/large-class
  [sentence(`Class "${NAME}" has ${N} methods in ${N} lines`), (name, methods, lines) => `"${name}" sınıfı ${lines} satırda ${methods} metot içeriyor`],
  [
    sentence(`The class spans ${N} lines \\(limit ${N}\\) and has ${N} methods \\(limit ${N}\\)\\.`),
    (lines, lineLimit, methods, methodLimit) => `Sınıf ${lines} satır kaplıyor (sınır ${lineLimit}) ve ${methods} metot içeriyor (sınır ${methodLimit}).`,
  ],
  // maintainability/large-file
  [sentence(`File has ${N} lines of code`), (n) => `Dosyada ${n} kod satırı var`],
  [
    sentence(`The file contains ${N} code lines \\(${N} lines in total\\) and ${N} functions; the limit is ${N} code lines\\.`),
    (code, total, functions, limit) => `Dosyada ${code} kod satırı (toplam ${total} satır) ve ${functions} fonksiyon var; sınır ${limit} kod satırı.`,
  ],
  // maintainability/high-fan-out
  [sentence(`File depends on ${N} modules`), (n) => `Dosya ${n} modüle bağımlı`],
  [
    sentence(`The file imports or requires ${N} distinct modules; the limit is ${N}\\. Only this file's own imports are counted\\.`),
    (n, limit) => `Dosya ${n} farklı modülü içe aktarıyor (import veya require); sınır ${limit}. Yalnızca bu dosyanın kendi içe aktarımları sayılır.`,
  ],
  // dead-code/unreachable
  [sentence(`Code after ${N} can never run`), (after) => `${after} ifadesinden sonraki kod hiçbir zaman çalışmaz`],
  [
    sentence(`${N} lines? follows? a ${N} statement in the same block and cannot be reached\\.`),
    (n, after) => `Aynı bloktaki bir ${after} ifadesinden sonra ${n} satır geliyor ve bu satırlara ulaşılamıyor.`,
  ],
  // maintainability/todo-marker
  [sentence(`${N} comment`), (kind) => `${kind} yorumu`],
  [
    sentence(`A comment on this line contains the marker ${N}: “([\\s\\S]*)”\\. The marker is found in comments only, written in capitals as a whole word\\.`),
    (kind, text) => `Bu satırdaki bir yorum ${kind} işaretini içeriyor: “${text}”. İşaret yalnızca yorumlarda, büyük harflerle ve tam sözcük olarak yazıldığında bulunur.`,
  ],
  // dead-code/unused-variable
  [sentence(`Variable "${NAME}" is never used`), (name) => `"${name}" değişkeni hiç kullanılmıyor`],
  [
    sentence(`"${NAME}" is declared in "${NAME}" and no other identifier in the file has that name\\.`),
    (name, fn) => `"${name}", "${fn}" içinde tanımlanmış ve dosyadaki başka hiçbir tanımlayıcı bu adı taşımıyor.`,
  ],
  // smell/magic-numbers
  [sentence(`Function "${NAME}" uses ${N} unnamed numbers`), (name, n) => `"${name}" fonksiyonu ${n} adsız sayı kullanıyor`],
  [
    sentence(`${N} numeric literals are used directly in the logic of this function; the limit is ${N}\\. Numbers that are already named by a constant, a property or a default value are not counted\\.`),
    (n, limit) => `Bu fonksiyonun mantığında ${n} sayısal değer doğrudan kullanılıyor; sınır ${limit}. Bir sabit, özellik veya varsayılan değerle zaten adlandırılmış sayılar sayılmaz.`,
  ],
  // dead-code/unused-import
  [sentence(`Import "${NAME}" is never used`), (name) => `"${name}" içe aktarımı hiç kullanılmıyor`],
  [
    sentence(`"${NAME}" is imported from "${NAME}" but no identifier or comment in the file refers to it\\.`),
    (name, module) => `"${name}", "${module}" modülünden içe aktarılmış ancak dosyadaki hiçbir tanımlayıcı veya yorum ona başvurmuyor.`,
  ],
  // security/eval
  [sentence(`Dynamic code execution with ${NAME}`), (name) => `${sink(name)} ile dinamik kod çalıştırma`],
  [
    sentence(`${NAME} runs a string as code, and the string here is built with ${BUILT}\\. If any part of it comes from user input, an attacker can run their own code\\.`),
    (name, how) => `${sink(name)} bir metni kod olarak çalıştırıyor ve buradaki metin ${built(how)} oluşturuluyor. Herhangi bir kısmı kullanıcı girdisinden geliyorsa saldırgan kendi kodunu çalıştırabilir.`,
  ],
  [
    sentence(`${NAME} runs a string as code\\. The argument is ${BUILT}; code built from strings cannot be checked by tools and blocks a strict Content Security Policy\\.`),
    (name, how) => `${sink(name)} bir metni kod olarak çalıştırıyor. Argüman ${TR_BUILT_NOUN[how] ?? how}; metinden oluşturulan kod araçlarla denetlenemez ve katı bir İçerik Güvenliği Politikası’nı (CSP) engeller.`,
  ],
  // security/command-injection
  [sentence(`Shell command built at run time in ${NAME}`), (name) => `${name} içinde çalışma anında oluşturulan kabuk komutu`],
  [
    sentence(`${NAME} passes its command to a shell, and the command here is built with ${BUILT}\\. Input that reaches it can add shell commands of its own\\.`),
    (name, how) => `${name} komutunu bir kabuğa veriyor ve buradaki komut ${built(how)} oluşturuluyor. Ona ulaşan bir girdi kendi kabuk komutlarını ekleyebilir.`,
  ],
  // security/sql-injection
  [sentence(`SQL query built from strings in ${NAME}`), (name) => `${name} içinde metinden oluşturulan SQL sorgusu`],
  [
    sentence(`The SQL passed to ${NAME} is built with ${BUILT}\\. Values inserted this way are not escaped and can change the query\\.`),
    (name, how) => `${name} çağrısına verilen SQL ${built(how)} oluşturuluyor. Bu şekilde eklenen değerler kaçışlanmaz ve sorguyu değiştirebilir.`,
  ],
  // security/html-injection
  [sentence(`HTML inserted without escaping through ${NAME}`), (name) => `${name} üzerinden kaçışlanmadan eklenen HTML`],
  [
    sentence(`The value written as HTML through ${NAME} is (a template literal with substitutions|built by string concatenation|not a fixed string|a fixed string)\\. If it can contain user input, it can inject scripts \\(cross-site scripting\\)\\.`),
    (name, what) => `${name} üzerinden HTML olarak yazılan değer ${TR_HTML_VALUE[what] ?? what}. Kullanıcı girdisi içerebiliyorsa betik enjekte edebilir (siteler arası betik çalıştırma, XSS).`,
  ],
  // security/weak-crypto
  [sentence(`Weak cryptographic algorithm: ${NAME}`), (name) => `Zayıf kriptografik algoritma: ${name}`],
  [
    sentence(`${NAME} uses an algorithm or mode that is no longer considered secure\\. It must not protect passwords, signatures or confidential data\\.`),
    (name) => `${name} artık güvenli kabul edilmeyen bir algoritma veya mod kullanıyor. Parolaları, imzaları veya gizli verileri korumak için kullanılmamalı.`,
  ],
  // security/tls-verification-disabled
  [sentence(`TLS certificate verification is disabled \\(${NAME}\\)`), (name) => `TLS sertifika doğrulaması kapalı (${name})`],
  [
    sentence(`With ${NAME}, connections accept any certificate, so an attacker on the network can read and change the traffic\\.`),
    (name) => `${name} ile bağlantılar her sertifikayı kabul ediyor; ağdaki bir saldırgan trafiği okuyup değiştirebilir.`,
  ],
  // security/hardcoded-secret
  [sentence(`Possible ${NAME} in the source code`), (kind) => `Kaynak kodda olası ${secret(kind)}`],
  [
    sentence(`A string in this file has the format of a ${NAME}\\. Secrets in source code are visible to everyone with access to the repository and stay in its history\\. The value is not stored by this analysis\\.`),
    (kind) => `Bu dosyadaki bir metin ${secret(kind)} biçiminde. ${SECRETS_VISIBLE}`,
  ],
  [sentence(`Fixed value assigned to "${NAME}"`), (name) => `"${name}" adına sabit bir değer atanmış`],
  [
    sentence(`A fixed string is assigned to "${NAME}", a name used for secrets\\. Secrets in source code are visible to everyone with access to the repository and stay in its history\\. The value is not stored by this analysis\\.`),
    (name) => `Gizli bilgiler için kullanılan bir ad olan "${name}" adına sabit bir metin atanmış. ${SECRETS_VISIBLE}`,
  ],
  // security/insecure-random
  [sentence(`Math.random used for "${NAME}"`), (name) => `"${name}" için Math.random kullanılmış`],
  [
    sentence(`Math\\.random is not cryptographically secure: its values can be predicted\\. "${NAME}" looks like a value that must not be guessable\\.`),
    (name) => `Math.random kriptografik olarak güvenli değildir: değerleri tahmin edilebilir. "${name}" tahmin edilmemesi gereken bir değere benziyor.`,
  ],
  // security/permissive-cors
  [sentence('CORS allows every origin together with credentials'), () => 'CORS, kimlik bilgileriyle birlikte her kaynağa izin veriyor'],
  [
    sentence(`The configuration sets ${NAME} and credentials: true\\. Any website can then send requests with the user’s cookies and read the responses\\.`),
    (name) => `Yapılandırma ${name} ve credentials: true ayarlıyor. Böylece herhangi bir web sitesi kullanıcının çerezleriyle istek gönderip yanıtları okuyabilir.`,
  ],
];

const PATTERNS: Record<Locale, readonly Pattern[] | null> = { en: null, tr: TR_PATTERNS };

/** An issue title or description in the interface language; the stored text when it is not recognised. */
export function localizeIssueText(locale: Locale, text: string): string {
  const patterns = PATTERNS[locale];
  if (!patterns) return text;
  for (const [pattern, build] of patterns) {
    const match = pattern.exec(text);
    if (match) return build(...match.slice(1));
  }
  return text;
}

/** Names of the values a rule records as evidence, by their key in the stored JSON. */
const TR_EVIDENCE: Record<string, string> = {
  metric: 'Ölçüt',
  value: 'Değer',
  threshold: 'Eşik',
  criticalThreshold: 'Kritik eşik',
  veryLongThreshold: 'Çok uzun eşiği',
  veryLargeThreshold: 'Çok büyük eşiği',
  construct: 'Yapı',
  cyclomaticComplexity: 'Döngüsel karmaşıklık',
  totalComplexity: 'Toplam karmaşıklık',
  complexityThreshold: 'Karmaşıklık eşiği',
  functionLines: 'Fonksiyon satırları',
  nestingDepth: 'İç içe geçme derinliği',
  parameters: 'Parametreler',
  methods: 'Metotlar',
  methodsThreshold: 'Metot eşiği',
  lines: 'Satırlar',
  linesThreshold: 'Satır eşiği',
  totalLines: 'Toplam satır',
  properties: 'Özellikler',
  functions: 'Fonksiyonlar',
  after: 'Şundan sonra',
  marker: 'İşaret',
  text: 'Metin',
  occurrences: 'Geçtiği yerler',
  name: 'Ad',
  function: 'Fonksiyon',
  module: 'Modül',
  copies: 'Kopyalar',
  files: 'Dosyalar',
  tokens: 'Simgeler',
  duplicatedLines: 'Yinelenen satırlar',
  sink: 'Hedef',
  argument: 'Argüman',
  secretType: 'Gizli bilgi türü',
};

const EVIDENCE: Record<Locale, Record<string, string> | null> = { en: null, tr: TR_EVIDENCE };

const humanize = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/^./, (first) => first.toUpperCase());

/** Label of an evidence value: translated when known, otherwise the key spelled out. */
export function evidenceLabel(locale: Locale, key: string): string {
  return EVIDENCE[locale]?.[key] ?? humanize(key);
}

/** Remediation steps (one per line, optionally bulleted), each translated; unknown lines stay as stored. */
export function localizeRemediation(t: T, text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const [, bullet = '', step = ''] = /^(\s*[-*]\s*)?(.*)$/.exec(line) ?? [];
      return step.trim() ? `${bullet}${t(step.trim())}` : line;
    })
    .join('\n');
}
