# Norba Civ

Conversano e i comuni confinanti (Castellana Grotte, Mola di Bari, Monopoli, Polignano a Mare,
Putignano, Rutigliano, Turi) come mappa di Civilization, costruita da dati pubblici reali.
Ispirato a *usaciv* di Andrej Karpathy.

## Gioca online

Il gioco è pubblicato su GitHub Pages: ogni push su `main` lo ricompila e lo ripubblica
(workflow in `.github/workflows/pages.yml`). Le partite si salvano nel browser di ciascun giocatore.

## Uso

```bash
uv sync                               # dipendenze Python
uv run python -m pipeline.fetch       # scarica le fonti in data/raw (con cache; Sentinel-2 ~5 min)
uv run python -m pipeline.export      # genera web/public/tiles.json

cd web && npm install && npm run dev  # http://localhost:5173
```

## Come si gioca (prototipo "Contesa tra comuni")

Clicca **▶ Gioca** e scegli un comune; gli altri 7 li gioca il computer, ognuno con il suo carattere.

- **Turni:** ogni turno è una stagione e la partita dura 40 turni, cioè 10 anni. **Fine turno** (oppure il tasto Invio) passa alla stagione dopo.
- **Inizio:** ogni città parte con gli esagoni entro 2 anelli dal centro. Il resto è terra libera, più scura sulla mappa.
- **Esagoni tratteggiati:** sono quelli che puoi prendere. Cliccane uno e scegli nel pannello:
  - **Prendi** con ✨ Influenza, che viene da Cultura, Fede e popolazione;
  - **Compra** con 💰 Oro, che costa di più;
  - **Strappa** un esagono di confine a un vicino; il costo include la sua "tenuta". Il centro città e il suo primo anello non si toccano.
- **Pretesa storica:** gli esagoni del tuo comune reale costano meno.
- **Masserie:** sui tuoi esagoni con masseria puoi **restaurarle e fortificarle** con ⚙️ Produzione. Danno +1 Cibo e +1 Oro, e diventano quasi impossibili da strappare.
- **Crescita:** la città cresce col 🌾 Cibo. Il Cibo di ogni esagono segue l'NDVI reale della stagione: il grano rende in primavera, d'estate quasi nulla.
- **Vittoria:** vince chi ha più **prestigio** = esagoni + 2×popolazione + 2×masserie + 3×masserie fortificate.

Le regole stanno in `web/src/game.ts`: costi, crescita, carattere dei comuni.

## Come funziona

- **Griglia:** H3 risoluzione 8 (~0,74 km² per esagono): 845 esagoni di terra più una fascia di mare.
  Ogni esagono va al comune che contiene il suo centro.
- **Terreno:** si ricava dal DEM Copernicus.
  - Prateria sotto i 120 m, Pianura sopra.
  - Colline oltre i 330 m o con rilievo marcato (deviazione standard > 14 m).
  - Mare e Costa da WorldCover.
- **Feature:** boschi da OSM (`landuse=forest`, `natural=wood`), laghi dai poligoni d'acqua OSM,
  lame dai `waterway`.
- **Colture:** i dati ISTAT del 7° Censimento dell'agricoltura 2020 (ettari per comune di olivo,
  vite, fruttiferi, ortive, seminativi e prati) sono ripartiti sugli esagoni del comune in proporzione
  a ciò che si vede dal satellite.
  - Alberi: olivo, prevalente in pianura, e ciliegio/frutta, prevalente in quota.
  - Seminativi e prati: vite a tendone, ortaggi, cereali.
  - OSM rinforza la stima dove ci sono vigneti o frutteti mappati.
  - Attenzione: ISTAT assegna la superficie al comune del centro aziendale, quindi è una stima, non
    una mappa parcellare. La lente "Colture" mostra la coltura prevalente.
- **Vegetazione (Sentinel-2):** compositi mensili 2025 di NDVI e NDMI a 20 m, calcolati in
  `pipeline/sentinel2.py`.
  - Fonte: catalogo STAC Earth Search (COG pubblici su AWS).
  - Per ogni mese e tile si usano le 2 scene meno nuvolose, se ne aggiungono fino a 8 se il mese è
    nuvoloso, si mascherano le nuvole con SCL e si prende la mediana.
  - Su ogni esagono: profilo NDVI mensile, NDVI medio ed estivo, NDMI estivo, e "firme
    stagionali" per punto (in `pipeline/layers/vegetation.py`):
    - olivo: albero il cui verde crolla tra aprile e maggio;
    - ciliegio/frutta: albero che tiene tra aprile e maggio;
    - verde estivo irriguo;
    - piatto tutto l'anno (tendoni coperti);
    - ciclo dei cereali;
    - prato.
  - Le firme sono pesi per ripartire gli ettari ISTAT dentro ogni comune, non una classificazione.
    A livello comunale olivo e ciliegio restano difficili da separare con dati mensili.
  - Il quartile di NDVI medio più alto tra gli esagoni coltivati è "terra fertile": +1 Cibo.
- **Risorse:** la coltura prevalente diventa risorsa quando copre almeno metà dell'esagono. A queste
  si aggiungono pietra (cave OSM) e pesce (vicino ai porti).
- **Masserie:** vengono dal PPTR della Regione Puglia (layer "stratificazione insediativa – siti
  storico culturali": masserie, jazzi, casini, trappeti), da OSM e da Wikidata, deduplicate.
  - Ogni masseria dà +1 Cibo e +1 Oro all'esagono (al massimo 2 per esagono).
  - Quelle storiche (PPTR o Wikidata) danno anche +1 Cultura.
- **Strade:** tracciato reale OSM, semplificato. Le statali si vedono sempre; provinciali, comunali e
  vicinali compaiono man mano che si zooma.
- **Città:** una per comune. Popolazione Civ = `round(log2(residenti/1000)) + 1`; residenti
  ISTAT presi da Wikidata.
- **Meraviglie** (più Castiglione, il borgo medievale con le mura megalitiche, aggiunto a mano): luoghi Wikidata con almeno 3 voci Wikipedia collegate (castelli, basiliche,
  grotte, siti archeologici), più i Laghi di Conversano. Gli altri luoghi diventano siti che danno
  +Cultura o +Fede.
- **Distretti:** come in Civ, gli slot sono `1 + (pop-1)//3`. Si sceglie tra Porto, Luogo sacro,
  Piazza del teatro, Centro commerciale e Zona industriale in base ai dati del comune.
- **Rese:** le regole stanno in `pipeline/yields.py` e sono fatte per essere ritoccate.

## Struttura

- `pipeline/`
  - `config.py`: comuni, area, risoluzione
  - `fetch.py`: download delle fonti
  - `build_grid.py`: dai confini agli esagoni
  - `layers/`: `terrain`, `landcover`, `features`, `cities`, `wonders`
  - `yields.py`
  - `export.py`: orchestrazione e distretti; produce `tiles.json`
- `web/`: Vite + TypeScript + Canvas 2D
  - `src/render.ts`: disegno procedurale
  - `src/lenses.ts`: lenti
  - `src/ui.ts`: pannello informativo
  - `src/main.ts`: camera e input

## Fonti e licenze

- © OpenStreetMap contributors (ODbL): confini, strade, ferrovie, acqua, uso del suolo
- Copernicus DEM GLO-30 (© DLR/Airbus, distribuito da ESA): quote
- ESA WorldCover 2021 v200 (CC-BY 4.0): copertura del suolo
- Wikidata (CC0): popolazione (fonte ISTAT) e luoghi notevoli
- ISTAT, 7° Censimento generale dell'agricoltura 2020 (CC-BY 4.0), dataflow `DF_DCAT_CENSAGRIC2020_CROPS_ALL`
- Copernicus Sentinel-2 L2A (dati Copernicus modificati, 2025), via Earth Search / AWS Open Data
- Regione Puglia, PPTR – Sistema delle tutele (shapefile in `data/raw/pptr/pptr_tutele.zip`, ~170 MB)

## Licenze

- **Codice:** MIT (vedi `LICENSE`).
- **Dati della mappa** (`web/public/tiles.json`): è un database derivato e mantiene le licenze delle fonti.
  - La parte derivata da OpenStreetMap è © OpenStreetMap contributors, sotto **ODbL**.
  - ISTAT ed ESA WorldCover sono CC-BY 4.0, Wikidata è CC0.
  - Copernicus DEM e Sentinel-2: "contiene dati Copernicus modificati".
  - Regione Puglia: PPTR, Sistema delle tutele.
