# SIMAP Solo

Solo-Freelancer Go/No-Go + Offerte-Entwurf für Ausschreibungen von SIMAP (CH) und
deutschen Vergabeportalen: SubReport, TED (Tenders Electronic Daily) und
Vergabeplattform Bund. Der Nutzer wählt die Quelle und fügt den Link ein; Abruf
mit robustem HTML-/PDF-Fallback (Demo-Ausschreibung je Quelle, klar
gekennzeichnet) und gleicher Analyse-Pipeline (Go/No-Go, Checkliste, Fristen,
Offerte-Entwurf).

## Vorschau starten

```sh
SIMAP_DEMO=1 npm start   # Port 3100, bindet auf 0.0.0.0
```

- LAN: http://192.168.178.65:3100/
- Tailscale: http://100.72.226.91:3100/

## Tailscale-Zugriff (TrueNAS-Host, einmalig)

Der Server bindet bereits auf `0.0.0.0:3100` (`server.js`). Die Tailscale-IP
antwortet aber mit `Connection refused`, weil der TrueNAS-Host den Port 3100
nur ins LAN weiterleitet (das Portal auf 18765 ist über Tailscale erreichbar).
Auf dem Host einmalig:

1. Container/VM: Port 3100 auf **allen** Host-Schnittstellen veröffentlichen
   (z. B. Docker-Port-Mapping `3100:3100` ohne feste LAN-IP-Bindung).
2. TrueNAS-Web-UI: Firewall-Regel für **TCP 3100** auf der Tailscale-Schnittstelle
   (`tailscale0`) erlauben (Quelle: Tailscale-Netz `100.64.0.0/10`, Ziel: Port 3100).
3. Verifizieren von einem anderen Gerät im Tailnet:
   `curl -I http://100.72.226.91:3100/` → erwartet `HTTP/1.1 200 OK`.

## Benutzerkonten

Registrierung + Login sind lokal (JSON-Datei `data/users.json`, Passwörter mit
scrypt gehasht, Session per HttpOnly-Cookie). Das Gratis-Limit von 3 Analysen
gilt pro Konto. Über `SIMAP_USERS_FILE` kann der Pfad geändert werden.

## Stripe — Zahlungslinks (Live)

Die Live-Zahlungslinks sind bereits von Management erstellt und in der App
aktiv eingebunden (Konto „Tim Stubbe Marketing & Handel", Produkt
`prod_Vt6s8fpUebzFsR`). Der Abo-Button führt direkt zu Stripe — mit
Region-Auswahl, Default Schweiz:

| Region | Preis | Zahlungslink |
|---|---|---|
| Schweiz | CHF 19 / Monat | https://buy.stripe.com/bJe9ASbj1fKD7r87wk2wU0g |
| EU | EUR 21 / Monat | https://buy.stripe.com/6oUcN4evd1TN4eW7wk2wU0h |

Die Links liegen zentral in `lib/stripe.js` (`PAYMENT_LINKS`) und sind über
Env überschreibbar: `STRIPE_PAYMENT_LINK_CHF` / `STRIPE_PAYMENT_LINK_EUR`.
Es werden keine Secret Keys ins Repo geschrieben; Produkt/Preis werden
nicht aus dem Code angelegt.

**Was live ist / was noch Webhook braucht:** Ohne `STRIPE_SECRET_KEY` /
`STRIPE_PRICE_ID` greift der Zahlungslink-Fallback — die Zahlung läuft
bei Stripe, aber der Abo-Status wird **nicht automatisch** synchronisiert
(Anzeige: „Zahlung erfolgt, Status wird manuell geprüft"). Für automatische
Status-Sync (aktiv/inaktiv) sind Secret-Key + Webhook nötig (siehe unten).
Mit gesetzten Keys bleibt die Checkout-Session-Route nutzbar und der
Abo-Button ruft sie statt des Direkt-Links auf.

## Stripe einrichten (Checkout-Session + Webhook)

Der Preis wird über `STRIPE_PRICE_ID` konfiguriert — es werden keine
Produkte/Preise aus dem Code angelegt und keine Keys ins Repo geschrieben.
Management legt Produkt/Preis separat an:

1. **Produkt + Preis anlegen** (Stripe-Dashboard → Produkte): „SIMAP Solo
   Monatsabo", **CHF 19, Währung CHF, wiederkehrend monatlich** (EU: EUR 21).
   Die Preis-ID (`price_…`) in `STRIPE_PRICE_ID` setzen.
2. **Env-Variablen** setzen:
   - `STRIPE_SECRET_KEY` — Secret-Key (`sk_test_…` für Test, `sk_live_…` für Live)
   - `STRIPE_PRICE_ID` — Preis-ID aus Schritt 1
   - `STRIPE_WEBHOOK_SECRET` — Signing-Secret des Endpunkts aus Schritt 3
   - `STRIPE_PAYMENT_LINK_CHF` / `STRIPE_PAYMENT_LINK_EUR` — optional, überschreibt die Default-Links
3. **Webhook-Endpunkt** registrieren: URL `https://<deine-Domain>/stripe/webhook`,
   Events: `checkout.session.completed`, `customer.subscription.updated`,
   `customer.subscription.deleted`. Das Signing-Secret in
   `STRIPE_WEBHOOK_SECRET` setzen.
4. **Test- vs. Live-Modus**: Mit `sk_test_…` und Test-Preis läuft alles mit
   Testkarten (`4242 4242 4242 4242`). Die **Live-Aktivierung** (Live-Key,
   Live-Preis, Live-Webhook) erfolgt erst nach Freigabe durch Tim.

Checkout: Server-Route `POST /api/billing/checkout` erzeugt bei gesetzten
Keys eine Checkout Session (`mode: subscription`) für `STRIPE_PRICE_ID`,
Success/Cancel-Redirects zurück auf die App; ohne Keys liefert sie den
Zahlungslink der gewählten Region. Der Webhook setzt den Abo-Status des
Kontos (aktiv/inaktiv) über Signaturprüfung.
