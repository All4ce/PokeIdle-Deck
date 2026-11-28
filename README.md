# PokeIdle Hub

Aplicativo desktop independente que abre o [PokeIdle.io](https://pokeidle.io/app) em quatro abas do Electron. Cada aba mantém seu próprio perfil de navegação e exibe o nome e o nível do personagem após o login.

## Como executar

Va em Release e baixe a versao .zip do projeto e execute o arquivo .exe.

ou

Com Node.js 22.12 ou superior e pnpm 10 instalados, execute na pasta do projeto:

```sh
pnpm install --frozen-lockfile
pnpm start
```

No Windows, também é possível abrir `Abrir PokeIdle Hub.cmd` depois de instalar as dependências.

Entre diretamente no jogo com uma conta por aba. As sessões ficam no diretório de dados local do Electron, fora do repositório. O hub lê o nome e o nível exibidos pelo jogo para atualizar as abas.

## Verificação

```sh
pnpm check
```

## Licença

O código do hub é disponibilizado sob a licença MIT. O jogo, suas marcas e seus conteúdos pertencem aos respectivos titulares. O uso do jogo segue os [termos do PokeIdle.io](https://pokeidle.io/termos).
