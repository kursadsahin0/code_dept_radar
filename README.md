# Code Debt Radar

Git repolarınızdaki teknik borcu ölçen ve öncelik sırasına koyan bir web uygulaması. Bir repo bağlayın, analizi başlatın; borç skorunu, öncelikli sorunları ve zaman içindeki eğilimi görün.

## Özellikler

- **Borç skoru:** karmaşıklık, kod tekrarı, kullanılmayan kod ve riskli kalıplar, şiddet ve çaba açısından sıralanır.
- **Eğilim takibi:** her analiz bir öncekiyle karşılaştırılır; neyin iyileştiği ya da kötüleştiği görünür.
- **GitHub entegrasyonu:** GitHub App ile özel ve açık repolar bağlanır. Uygulama yalnızca okuma izni ister.
- **Açık repo URL'si:** GitHub App olmadan da açık bir repo adresiyle analiz başlatılabilir.
- **Çok kiracılı yapı:** Her organizasyonun verisi PostgreSQL Row Level Security ile diğerlerinden ayrılır.
- **Güvenli analiz:** Repo dosyaları ayrı bir süreçte (isteğe bağlı olarak konteynerde, ağsız) okunur ve ayrıştırılır.

## Mimari

| Parça | Ne yapar |
|---|---|
| `apps/web` | Next.js (App Router) arayüzü ve API |
| `apps/web/src/worker` | Analiz kuyruğunu işleyen worker süreci |
| `packages/analysis-engine` | Analiz motoru |
| `packages/db` | Prisma şeması ve migrasyonlar |
| PostgreSQL | Veri ve iş kuyruğu (ek bir kuyruk sistemi yok) |
| Firebase Auth | Google ile giriş |

Ayrıntılar için `docs/` klasörüne bakın: `DEPLOYMENT.md`, `WORKER_SETUP.md`, `GITHUB_INTEGRATION.md`, `SECURITY_PLAN.md`.

## Gereksinimler

- Node.js 24
- pnpm (Corepack ile: `corepack enable`)
- Docker (yerel PostgreSQL ve servisler için)

## Kurulum

```bash
git clone <repo-adresi>
cd code-debt-radar
corepack pnpm install
cp .env.example .env   # değerleri doldurun
docker compose up -d   # yerel PostgreSQL, MinIO, Mailpit
corepack pnpm --filter @cdr/db migrate:deploy
corepack pnpm --filter @cdr/web dev --port 3100
```

Uygulama: http://localhost:3100

## Analiz worker'ı

Analizler web uygulamasının içinde çalışmaz. Ayrı bir worker süreci kuyruktan işi alır:

```bash
corepack pnpm worker
```

Worker çalışmazsa analizler **Sırada** durumunda kalır.

## Ortam değişkenleri

Tüm değişkenler `.env.example` içinde açıklanmıştır. Önemli olanlar:

| Değişken | Açıklama |
|---|---|
| `DATABASE_URL` | PostgreSQL bağlantısı (uygulama rolü: `cdr_app`) |
| `ENCRYPTION_KEY` | Token şifreleme anahtarı (`openssl rand -base64 32`) |
| `APP_URL` | Uygulamanın genel adresi |
| `NEXT_PUBLIC_FIREBASE_*` | Firebase web yapılandırması |
| `GITHUB_APP_*` | GitHub App bilgileri (bkz. `docs/GITHUB_INTEGRATION.md`) |
| `GITHUB_WEBHOOK_SECRET` | GitHub webhook imza anahtarı |

`GITHUB_APP_*` değerleri birlikte girilmelidir ve `ENCRYPTION_KEY` zorunludur.

## Komutlar

```bash
corepack pnpm dev          # geliştirme sunucusu
corepack pnpm typecheck    # tip kontrolü
corepack pnpm lint         # lint
corepack pnpm test         # testler (gerçek PostgreSQL gerekir)
corepack pnpm worker       # analiz worker'ı
```

## Dağıtım

Canlı ortam kurulumu, veritabanı rolleri ve yedekleme için `docs/DEPLOYMENT.md` dosyasına bakın.

## Güvenlik

Güvenlik açığı bildirmek için lütfen herkese açık bir issue açmayın; proje sahibiyle özel olarak iletişime geçin. Güvenlik tasarımı `docs/SECURITY_PLAN.md` içinde açıklanmıştır.

## Lisans

<lisans bilgisini ekleyin>
