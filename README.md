# Duman Burger

Türkçe, mobil uyumlu hamburger menüsü. Ürünler ve fiyatlar örnektir.

## Çalıştırma

```sh
npm ci
npm run dev
```

Terminalde çıkan **Local** adresini aç. Aynı Wi-Fi ağındaki bir telefonda denemek için **Network** adresini kullan.

## Arkadaşlarla Pişti

1. **Oyunlar → Pişti** menüsünden adını yazıp 2 kişilik veya 4 kişilik eşli bir oda aç.
2. Oda kodunu ya da davet bağlantısını arkadaşlarına gönder. Kodla katılanlar Pişti ekranındaki **Odaya katıl** seçeneğini kullanabilir.
3. Herkes bağlandığında oda sahibi **Oyunu başlat** düğmesine basar. Kopan oyuncu aynı tarayıcı sekmesinde 2 dakika içinde tekrar bağlanabilir.

Geliştirme ve önizleme komutları oyun sunucusunu da çalıştırır. Farklı cihazlarla yerelde denemek için, davet bağlantısını **Network** adresinden açılan masada oluştur.

## Arkadaşlarla Okey

**Oyunlar → Okey** üzerinden dört kişilik bir klasik Okey masası aç. Arkadaşların davet bağlantısıyla veya oda koduyla katılabilir. Taşları sıralamak için ıstakadaki düğmeleri kullanabilir ya da iki taşa sırayla dokunup yerlerini değiştirebilirsin. Sıra sendeyken fazlalık taşı seç ve **Seçili taşı at** düğmesine bas. Kalan 14 taşın geçerli perler veya yedi çift oluşturuyorsa aynı taşı seçip **Elimi bitir** düğmesini kullan.

Pişti ve Okey odaları ayrıdır. İki oyun da aynı Node.js sunucusunda çalışır ve kopan oyuncunun koltuğu 2 dakika saklanır.

## Yayınlama ve QR

### Vercel

1. GitHub reposunu Vercel’e bağla. [`vercel.json`](vercel.json) menüyü ve `/api/game` oyun uç noktasını aynı adreste yayımlar.
2. Vercel projesinde **Storage → Create Database → Upstash Redis** üzerinden veritabanını projeye bağla. Oyun API’si `KV_REST_API_URL` ve `KV_REST_API_TOKEN` değişkenlerini kullanır. Redis’i elle bağlarsan `UPSTASH_REDIS_REST_URL` ve `UPSTASH_REDIS_REST_TOKEN` da kullanılabilir. Bunları **Production** ortamında sunucu değişkeni olarak tanımla.
3. Değişkenler eklendikten sonra **Deployments → Redeploy** yap. Yayımlanmış adreste `/api/game` çıktısı `{"ok":true}` olduğunda Pişti ve Okey oda kurabilir.

### Node.js

`npm ci`, `npm run build` ve `npm start` çalıştır. Sunucu `PORT` ortam değişkenini (varsayılan `3000`) kullanır. Varsa ters vekil sunucuda `/socket.io/` için WebSocket ve HTTP isteklerini aynı Node sürecine yönlendir. Bu dağıtımda odalar sunucu belleğindedir; sunucu yeniden başlatıldığında aktif odalar kapanır.

### QR kodu

Yayımlanmış menüyü aç ve **QR Menü → QR kodu indir** ile baskıya uygun SVG dosyasını kaydet. Kod o anda açık olan menünün adresini kullanır. Her zaman sabit bir adresin kullanılmasını istiyorsan [`src/site-settings.js`](src/site-settings.js) dosyasındaki `menuUrl` değerine tam yayın adresini yaz ve yeniden derle.

Ürünleri, fiyatları ve fotoğraf dosyası adlarını [`src/menu-data.js`](src/menu-data.js) üzerinden değiştirebilirsin. Fotoğraflar `public/images/` altında.

## Başka oyun ekleme

Oyunu ayrı bir adreste yayımlayabilir veya HTML oyununu `public/oyun/` altına koyabilirsin. [`src/site-settings.js`](src/site-settings.js) dosyasında `gameUrl` değerini oyunun adresiyle (ör. `./oyun/index.html`) doldur. Yeni derlemede üst çubuktaki **Oyunlar** menüsünde **Oyna** bağlantısı görünür.

## Fotoğraf kaynakları

Görseller [Pexels lisansı](https://www.pexels.com/license/) kapsamında kullanılmıştır.

- [Kapak burgeri](https://www.pexels.com/photo/close-up-of-a-delicious-cheeseburger-30500760/)
- [Duman Klasik](https://www.pexels.com/photo/a-delicious-cheeseburger-with-lettuce-in-a-sesame-bun-8879375/)
- [Çifte Duman](https://www.pexels.com/photo/cheeseburger-on-black-background-21820165/)
- [Çıtır Tavuk](https://www.pexels.com/photo/close-up-shot-of-a-mouth-watering-chicken-burger-5474836/)
- [Baharatlı Patates](https://www.pexels.com/photo/french-fries-in-close-up-photography-8165289/)
- [Soğan Halkası](https://www.pexels.com/photo/close-up-photo-of-fried-onion-rings-with-dipping-sauce-12557549/)
- [Mozzarella Çubukları](https://www.pexels.com/photo/crispy-fried-mozzarella-sticks-with-dipping-sauce-29872923/)
- [Ev Limonatası](https://www.pexels.com/photo/a-lemonade-juice-with-drinking-straw-12931445/)
- [Buzlu Kola](https://www.pexels.com/photo/a-glass-of-cold-coca-cola-8880727/)
- [Çikolatalı Milkshake](https://www.pexels.com/photo/photo-of-a-milkshake-3908198/)
