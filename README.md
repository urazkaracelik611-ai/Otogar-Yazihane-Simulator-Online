# Otogar Yazıhane Simülatörü

Türkçe, mobil uyumlu ve iki kişiye kadar çevrimiçi oynanabilen bilet satış oyunu. Oda koduyla arkadaşını davet et; aynı yolcuyu, koltuk planını ve kasayı eş zamanlı paylaşın.

## Yerelde çalıştırma

Node.js 20 veya üstünü kurup proje klasöründe:

```sh
npm start
```

Tarayıcıda `http://localhost:3000` adresini açın. Aynı ağdaki oyuncular bilgisayarın yerel IP adresiyle bağlanabilir.

## İnternete dağıtma (Render)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/urazkaracelik611-ai/Otogar-Yazihane-Simulator-Online)

Depoyu Render hesabına bağlayıp **New → Blueprint** ile `render.yaml` dosyasını seçerek ücretsiz web servisi oluşturun. Servis adresini iki oyuncu da açabilir; ana ekrandan bir oyuncu oda kurar, diğeri oda koduyla katılır. Ücretsiz servis boşta kaldığında uykuya geçebilir; yeniden başladığında açık odalar sıfırlanır.

## Telefona yükleme

Dağıtılmış siteyi Android Chrome'da açıp **Ana ekrana ekle / Uygulamayı yükle** seçeneğini kullanın. Uygulama çevrimiçi oyun için internet bağlantısı gerektirir; servis işçi dosyası yalnızca uygulama kabuğunu önbelleğe alır.

## Oynanış

Yolcu çağırın, istediği güzergâhı ve koltukları seçin, bilet satışını tamamlayın. Her seferin koltuk planı ve oda kasası ortaklaşa güncellenir.
