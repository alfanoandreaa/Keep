# keep

password manager personale, minimal, in italiano. web app installabile come pwa su iphone e mac. funziona offline, non fa richieste di rete e non ha tracciamento.

## come funziona

- alla prima apertura crei una **password master**. da lì viene derivata una chiave con pbkdf2-sha256 (600.000 iterazioni, salt casuale da 16 byte)
- tutte le voci sono cifrate con aes-gcm 256 (iv casuale nuovo a ogni salvataggio) e salvate in indexeddb. sul dispositivo non c'è niente in chiaro
- la chiave vive solo in memoria mentre keep è sbloccato. si blocca col pulsante "blocca" o da solo dopo 2 minuti senza attività
- il backup esportato è lo stesso blob cifrato: senza la password master è illeggibile
- **sblocco con face id / touch id** (impostazioni → sblocco rapido): crea una passkey nel portachiavi icloud e usa l'estensione webauthn prf per ricavare una chiave che cifra la password master sul dispositivo. serve safari su ios 18.4+ o macos 15+. la password master resta valida e serve per importare i backup
- **importa da testo** (dal menu backup): incolli una lista tipo `revolut — pin carta: 1234` o blocchi `nome` + `username: …`, vedi l'anteprima e le voci vengono create e cifrate subito. il testo incollato resta solo in memoria e viene cancellato alla chiusura

## avvio in locale

```sh
python3 -m http.server 8000
```

poi apri http://localhost:8000. serve un server (non `file://`) perché moduli js, service worker e web crypto lo richiedono.

## pubblicazione

la repo è collegata a vercel: ogni push su `main` pubblica in automatico. funziona anche su github pages (tutti i percorsi sono relativi). su iphone: apri il sito in safari → condividi → aggiungi alla schermata home.

## struttura

```
index.html            pagina unica + content security policy
css/style.css         design system (token), tema chiaro/scuro
js/crypto.js          pbkdf2, aes-gcm, generatore password
js/storage.js         indexeddb
js/vault.js           sessione, salvataggio, backup
js/data.js            categorie, etichette, tipi di voce
js/importer.js        lettura della lista incollata
js/bio.js             sblocco con face id / touch id (passkey + prf)
js/theme.js           tema automatico/chiaro/scuro, caricato prima del css
js/ui.js              interfaccia
js/fx.js              robustezza password, vibrazione, piccoli effetti
js/sheet.js           pannelli dal basso (apertura, chiusura, trascinamento)
js/app.js             avvio, blocco/sblocco, blocco automatico
sw.js                 cache offline
manifest.webmanifest  pwa
icons/splash/         schermate di avvio ios (chiaro e scuro)
vercel.json           header di sicurezza
```

## limiti (leggili)

- **codice non sottoposto ad audit**. è un progetto personale: usalo a tuo rischio
- **se perdi la password master i dati sono persi**. non esiste recupero
- **fai backup spesso**. safari può cancellare i dati dei siti non usati da tempo; la pwa installata e `navigator.storage.persist()` riducono il rischio ma non lo azzerano
- la cancellazione automatica degli appunti dopo 30 secondi è "best effort": alcuni browser (soprattutto safari) la bloccano se l'app non è in primo piano
- un dispositivo compromesso (malware, estensioni del browser) può leggere i dati mentre keep è sbloccato
- non c'è sincronizzazione tra dispositivi: si passa da uno all'altro con export/import del backup
