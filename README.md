<div align="center">

# Tela do carro

**Uma tela inicial de verdade para central multimídia Android:** o carro em 3D no meio, a música do lado e os apps a um toque.

[![Versão](https://img.shields.io/github/v/release/lucasdcorrea1/car-launcher?label=vers%C3%A3o&color=2f7bff)](https://github.com/lucasdcorrea1/car-launcher/releases/latest)
![Android 5.0+](https://img.shields.io/badge/Android-5.0%2B-3ddc84)
![Funciona sem internet](https://img.shields.io/badge/funciona-sem%20internet-ff9a2e)

<img src="docs/tour.gif" width="720" alt="Os quatro temas, o menu Estilo e a troca da cor do carro">

### [⬇️ Baixar o Lancer.apk](https://github.com/lucasdcorrea1/car-launcher/releases/latest/download/Lancer.apk)

</div>

## O que tem

- 🚗 **Carro 3D** que gira, aproxima e muda para a cor que você quiser
- 🎨 **Quatro temas animados**, com fundo, luzes e contornos próprios
- 🎵 **Som** com capa, nome da música e botões de pausar, avançar, pular e mutar
- 🔊 **Barra de volume** sempre à mão, na lateral
- 🗺️ **Atalhos grandes** para CarPlay, Waze, Mapas, Bluetooth e todos os apps da central
- 📱 **Meu CarPlay**, uma segunda tela só com os apps do dia a dia
- 🔄 **Atualização pelo próprio app**, com um toque

| Cor do carro | Menu Estilo |
|:---:|:---:|
| <img src="docs/car-color.png" alt="Carro vermelho no tema azul"> | <img src="docs/menu.png" alt="Menu Estilo aberto no tema vermelho"> |

## Como instalar

1. **Baixe** o [`Lancer.apk`](https://github.com/lucasdcorrea1/car-launcher/releases/latest/download/Lancer.apk) direto na central, ou copie para um pendrive (FAT32) pelo computador.
2. **Abra o arquivo** pelo gerenciador de arquivos da central.
3. Se aparecer um aviso de segurança, **permita instalar apps de fontes desconhecidas** e volte.
4. Toque em **Instalar** e depois em **Abrir**.
5. Aperte o botão **Home** da central, escolha **Tela do carro** e marque **Sempre**.
   Se a central não perguntar, abra **Apps → Escolher tela inicial**.
6. Para ver a capa e o nome da música, **toque no nome no card de som** e ligue **Tela do carro** na tela que abrir.

> [!TIP]
> Um botão abriu o app errado? **Segure o dedo nele** e escolha outro.

## Como atualizar

Com a central na internet, o app procura versão nova sozinho. Quando houver uma, aparece o aviso:

1. Toque em **Atualizar**. Ele baixa, confere o arquivo e abre o instalador.
2. Confirme em **Instalar**.

Para procurar na hora, use **Estilo → Atualizar**. O tema, a cor e os apps escolhidos continuam como estavam.

> [!NOTE]
> Na primeira atualização, o Android pode pedir para liberar a instalação de apps pela **Tela do carro**. É uma vez só.

O instalador só abre se o arquivo tiver o mesmo SHA-256 informado pelo GitHub, for deste app, mais novo e assinado com a mesma chave. Sem internet, tudo funciona igual; só a atualização espera.

## Centrais antigas

Em centrais sem WebGL ou com WebView antigo, o carro 3D é trocado por fotos dele em volta toda, com as mesmas cores e temas. A qualidade também baixa sozinha quando a central não acompanha.

> [!IMPORTANT]
> Os testes até agora foram em emuladores. Se algo falhar na sua central, [abra uma issue](https://github.com/lucasdcorrea1/car-launcher/issues) com o modelo e a versão do Android.

<details>
<summary><b>Para quem programa</b></summary>

<br>

Java puro e uma página local em um WebView, sem Gradle e sem bibliotecas Android.

| Pasta | O que tem |
|---|---|
| `src/` | Parte Android: apps, som, volume e atualização |
| `assets/www/` | A tela: HTML, CSS, JavaScript e o carro |
| `tools/car/` | Preparo do modelo 3D e das fotos do carro |
| `tools/legacy/` | Tradução da página para WebViews antigos |

O `build.sh` roda no Git Bash do Windows. Ele espera, na pasta apontada por `ANDROID_DEV`:

- `jdk17/`
- `sdk/` com `build-tools/33.0.2` e `platforms/android-33`
- `work/three/` com `npm install three@0.160 esbuild typescript`

```bash
ANDROID_DEV=/d/android-dev ./build.sh   # build/mestre-launcher.apk
```

Sem uma chave em `keystore/`, o build cria outra. Um APK assinado com ela não atualiza o app baixado daqui: é preciso desinstalar antes.

**Publicar uma versão:** aumente `versionCode` e `versionName` no `AndroidManifest.xml`, rode o build e crie uma release com a tag `vX.Y` e o APK com o nome `Lancer.apk`. Os apps instalados encontram a versão sozinhos.

</details>

## Créditos

- Modelo 3D [“Mitsubishi Lancer”](https://sketchfab.com/3d-models/mitsubishi-lancer-8d02638a33de4bbbb0b3be6b6d4e503e), de [Savelliy 07](https://sketchfab.com/savelliy07), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), modificado ([o que mudou](assets/www/car/CREDITS.txt))
- [three.js](https://threejs.org), licença [MIT](assets/www/car/three-LICENSE.txt)
- Fonte [Outfit](https://fonts.google.com/specimen/Outfit), licença [OFL](assets/www/fonts/OFL-Outfit.txt)

Projeto pessoal, sem ligação com a Mitsubishi, a Apple, o Waze ou a Faaftech. As marcas são dos seus donos.
