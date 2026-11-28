# PokeIdle Deck · prévia

Aplicativo desktop independente que abre o [PokeIdle.io](https://pokeidle.io/app) em quatro abas do Electron. Cada aba mantém seu próprio perfil de navegação e exibe o nome e o nível do personagem após o login.

## Como executar

Na pasta de trabalho original, abra `PokeIdle Deck Preview.exe` ou `Abrir PokeIdle Deck Preview.cmd`. Ambos podem usar o Electron já instalado na pasta pai.

Se mover a prévia para outro local, use Node.js 22.12 ou superior e pnpm 10 para instalar o Electron:

```sh
pnpm install --frozen-lockfile
pnpm start
```

Entre diretamente no jogo com uma conta por aba. A prévia guarda suas próprias sessões e preferências, separadas da versão anterior. O Deck lê o nome, o nível e o sprite exibidos no painel **Em campo** do PokeIdle.

Use **Multitela** para abrir a grade, **Foco** para ampliar um painel e **Suspender** para fechar a página e liberar seus recursos. O X remove a aba da interface. Suspender ou remover uma aba preserva os dados da sessão no perfil local.

O rodapé mostra o tempo da sessão, o tempo acumulado com o Deck aberto e a memória dos processos Electron. Em **Sobre**, você pode registrar leituras comparáveis com uma conta aberta, quatro abertas ou uma aberta e três suspensas. A leitura soma os conjuntos de trabalho dos processos e pode incluir páginas de memória compartilhadas.

A recuperação automática usa o aviso oficial de versão do jogo e tenta novamente em falhas de carregamento. O Deck sinaliza quando o jogo pede login.

A imagem do mascote acompanha esta prévia local. Confirme a permissão de uso antes de publicar a arte ou um executável que a inclua.

## Verificação

```sh
pnpm check
```

## Licença

O código do hub é disponibilizado sob a licença MIT. O jogo, suas marcas e seus conteúdos pertencem aos respectivos titulares. O uso do jogo segue os [termos do PokeIdle.io](https://pokeidle.io/termos).
