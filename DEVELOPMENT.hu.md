# Beszédkép – fejlesztési jegyzet

A cél egy telefonon futó webes vizualizáció, amely a mikrofon magyar vagy angol beszédéből folyamatosan megújuló képeket készít. A gyors reakció fontosabb a nagy felbontásnál.

## Hogyan alakult a prototípus?

- Az első változat a hang dinamikáját azonnal látható mozgássá alakította. Az absztrakt részecskék kevéssé mutatták meg, miről szólt a beszéd. A tartalmi kép készítését átvette egy helyben futó, szöveggel vezérelt SDXS modell.
- A külön alkalmazásban lejátszott hang közvetlen átvételére kipróbált natív csomag nem jutott el használható tesztig. A projekt böngészős irányban, mikrofonbemenettel folytatódott.
- Az első képgenerálás túl korán indult, gyakran már az első szó után. A 0.09 külön sorba tette az élő átiratot, beszédszünethez kötötte a képkérést, és növelte a hangpuffert. A képgenerátor alacsonyabb CPU-prioritást kapott. Megjelent a külön némítás, amely közben a futó képkérés befejeződhet.
- A 0.10 teljes képernyős nézetet adott a képhez. Folyamatos beszédnél 12 új felismert szó után is indulhat kép. Rövidebb részletnél legalább 1,2 másodpercnyi feldolgozott szünet kell. Új beszédnél a 24 szavas és 240 karakteres prompt legrégebbi része szorul ki. A készülő kép promptja a kérés indításától látható.

## A jelenlegi feldolgozás

Az AudioWorklet 16 kHz-es PCM-et ad a böngészős TinyASR-workernek. A hang dinamikája a vászon mozgását és fényét vezérli. A magyar szövegből a helyi OPUS-MT készít angol promptot. A helyi Python-végpont egy képkérést futtat egyszerre, SDXS Q8 súlyokkal és egy diffúziós lépéssel. A vászon addig az előző képet mutatja, majd 3,2 másodperc alatt átúsztat az újra. A jelenlegi képmotor kész PNG-t ad, köztes denoising-képkockák nélkül. Az átúszás a felületen történik.

## Eddigi ellenőrzés

- A mikrofon és a WebGL-vizuál első telefonos próbáján körülbelül 30 FPS látszott. Ez a korai részecskés változat mérése.
- A 192 × 192 pixeles helyi képkérés külön próbákon körülbelül 22–36 másodpercig futott a fejlesztői telefonon. A számok eltérő terhelés mellett születtek, és csak a képkérést mérik.
- Automatizáltan ellenőriztük a gördülő promptot, a beszédszünetet és a hossz alapján induló kéréseket, a prompt előzetes kijelzését, a teljes képernyős gomb kezelését, valamint a némítást folyamatban lévő képkérésnél. A geometriai próba öt vászonméreten ellenőrizte, hogy az animáció és az átúszás nem vágja le a kép széleit.
- A 0.10 teljes képernyős nézetének és némításának élő Android Chrome-próbája még nyitott. A modell gyorsabb futtatása és a tényleges köztes képkockák megjelenítése további mobilos mérést igényel.
