progetto: keep, un password manager personale, minimal e bellissimo da usare.
repo: https://github.com/alfanoandreaa/Keep.git (lavora qui, committa a piccoli passi con messaggi chiari)

OBIETTIVO
web app per un solo utente, italiana, installabile su iphone e mac come pwa. salva credenziali di tipo diverso (login, pin, codici, chiavi di backup, date). veloce, pulita, senza fronzoli.

STACK
html, css e javascript semplici, senza framework e senza build step, così si pubblica subito su vercel o github pages. nessuna libreria esterna, nessuna richiesta di rete, nessun tracciamento.
struttura file ordinata: index.html, css/, js/ (separare crypto, storage, ui), manifest.webmanifest, service worker per l'uso offline, icone, readme.md breve.
deploy: collegata a vercel dalla repo, ogni push su main pubblica automaticamente. aggiungi un vercel.json minimo solo se serve.

MODELLO DATI
ogni voce ha: titolo (es. "revolut"), categoria (banca, social, lavoro/scuola, dispositivo, altro) e una lista di campi liberi.
ogni campo ha: etichetta + valore + flag "segreto" (nascosto di default).
etichette rapide: username, email, password, pin, pin carta, pin dispositivo, codice di sicurezza, smart code, mobile code, codice login, chiave/backup key, data importante, nota. l'utente può scrivere anche un'etichetta personalizzata.
una piattaforma può avere più voci oppure più campi nella stessa voce: devono funzionare entrambi.

TIPI DA SUPPORTARE (struttura, non valori)
- login con username + password
- solo pin (uno o più: pin carta, pin app)
- email associata a un servizio
- banca con login, pin, mobile code, smart code, pin dispositivo
- data importante + pin
- chiave di backup lunga a gruppi (xxxx-xxxx-xxxx-xxxx)
- password di un dispositivo (computer, telefono)

FUNZIONI
- lista voci con ricerca istantanea e filtro per categoria
- crea / modifica / elimina voce (conferma sull'eliminazione)
- aggiungi e rimuovi campi in una voce con un tocco
- mostra/nascondi ogni campo segreto, copia con un tocco (feedback visivo breve), la copia negli appunti si cancella dopo 30 secondi
- generatore di password (lunghezza, simboli, numeri) richiamabile dal campo password
- schermata di blocco con password master: tutto cifrato con web crypto api (pbkdf2 con molte iterazioni + aes-gcm, salt e iv casuali). nessun dato in chiaro, mai
- blocco automatico dopo 2 minuti di inattività e pulsante blocca
- salvataggio in indexeddb, richiedi navigator.storage.persist()
- esporta backup cifrato (file) e importa backup, con avviso chiaro che il backup è importante
- alla creazione della password master avvisa che, se si perde, i dati non sono recuperabili

SICUREZZA
- mai committare dati, password o chiavi nella repo. aggiungi un .gitignore adeguato
- niente console.log di dati sensibili
- aggiungi una content security policy restrittiva nell'html
- spiega nel readme i limiti: codice non sottoposto ad audit, uso personale

DESIGN
- minimal: tanto spazio bianco, font di sistema, un solo colore d'accento
- tema chiaro e scuro automatico
- card pulite con angoli arrotondati, nessun gradiente, ombre appena percepibili
- una colonna su mobile, due colonne (lista + dettaglio) su desktop
- animazioni leggere (150-200ms)
- bottoni grandi e leggibili, ottimo uso da iphone (safe area, tocchi comodi)
- un solo bottone principale "+ nuova voce" sempre raggiungibile
- logo solo testuale "keep", nessuna icona decorativa
- stati vuoti con una breve frase
- accessibilità: contrasto buono, focus visibile, etichette corrette

STILE DEL CODICE
tutto il codice in minuscolo, senza commenti, stile semplice da studente di superiori, nomi chiari.

PROCESSO
1. prima di scrivere codice fammi al massimo 3 domande se qualcosa non è chiaro
2. costruisci per fasi: crypto e storage, poi ui, poi pwa, poi rifinitura
3. testa il flusso completo (creazione master, aggiunta voci, blocco, sblocco, export, import) con dati finti
4. alla fine dimmi in 3 righe come avviarlo in locale e come pubblicarlo
