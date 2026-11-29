# vibed-logo

Logo a böngészőben, gyerekeknek, magyarul és angolul. Nem kell semmit telepíteni: nyisd
meg az oldalt, írd be, hogy `előre 100`, és a teknőc már rajzol is.

**Kipróbálható itt:** <https://megzo.github.io/vibed-logo/>

A parancsok magyarul és angolul is működnek (`előre 100` ugyanaz, mint `fd 100`), és az
ékezetek sem számítanak: `előre`, `elöre` és `elore` is jó.

## Helyi futtatás

```sh
python3 -m http.server
```

Utána nyisd meg a <http://localhost:8000> címet.

## Tesztek

```sh
node --test
```

Node 22 vagy újabb kell hozzá. Nincs függőség és nincs build lépés.

## Licenc

MIT, lásd a [LICENSE](LICENSE) fájlt.
