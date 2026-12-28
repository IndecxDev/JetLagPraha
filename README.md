# Schovka Praha

Statická stránka, nepotřebuje server ani sestavení.

## Nasazení na GitHub Pages
1. Založte na github.com nový veřejný repozitář, třeba `schovka`.
2. Nahrajte do něj všechny soubory z této složky (Add file, Upload files).
3. Settings, Pages, Source: Deploy from a branch, větev `main`, složka `/ (root)`, Save.
4. Asi po minutě běží na `https://VASE-JMENO.github.io/schovka/`.

## Úpravy
- Výchozí pravidla: objekt `DEF` na začátku `app.js`.
- Místa a zastávky: `data.json`. Místo je `[název, šířka, délka, 1 = zapnuto]`, zastávka `[název, šířka, délka, linky, mezery]`. Mezery jsou zvlášť pro pracovní den, sobotu a neděli: dvojice od–do v minutách od půlnoci, kdy aspoň 16 minut nic nejede (5:00–24:00).
- Po změně zvyšte v `sw.js` číslo v `schovka-6`.

## Zdroje dat
Podklad a místa © přispěvatelé OpenStreetMap (ODbL), prosinec 2026. Linky a intervaly: CIS JŘ přes projekt tangero/jizdni-rady-czech-republic, jízdní řády 16., 19. a 20. 12. 2026. Polohy zastávek: PID přes projekt metro-now. Hranice městských částí: IPR Praha přes projekt click_that_hood, 2014.
