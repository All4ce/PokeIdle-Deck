# 🎴 PokéIdle Deck para PokéIdle.io

**Até quatro contas do PokéIdle.io em uma janela no Windows.**

O **PokéIdle Deck** é um aplicativo gratuito para jogar [PokéIdle.io](https://pokeidle.io/app) em **Aba única** ou **Multitela**. Você pode verificar a melhor caça no `/hunt`, configurar a reposição de poções e Pokébolas e controlar as automações de cada conta separadamente.

**[⬇️ Baixar PokéIdle Deck v0.3.8 · Windows x64](https://github.com/All4ce/PokeIdle-Deck/releases/tag/0.3.8)**

[Funcionalidades](#o-que-o-deck-faz) · [Capturas de tela](#capturas-de-tela) · [Código-fonte](#executar-pelo-código-fonte)

## Como instalar

1. Em **Assets**, baixe `PokeIdle-Deck-v0.3.8-Windows-x64.zip`.
2. Extraia todos os arquivos para uma pasta.
3. Abra **PokeIdle Deck.exe** e entre no jogo pela conta selecionada.

O ZIP já inclui o Electron. O executável é distribuído sem assinatura digital, então o Windows pode exibir um aviso na primeira abertura.

## O que o Deck faz

### Contas e interface

- **Aba única e Multitela.** Alterne entre o foco em uma conta e a grade com até quatro contas. O Deck reabre as contas que estavam abertas na última sessão e reutiliza os logins que continuam válidos.
- **Pausa por conta.** Suspenda uma conta para liberar recursos ou use **Pausar outras** para manter apenas a selecionada em execução. As contas suspensas voltam a rodar quando você as reativa.
- **Identificação por conta.** Veja o nome e o nível do treinador, o sprite do Pokémon ativo quando disponível e o total de Pokémon protegidos contra venda que estão fora da equipe.
- **Tema e acompanhamento.** Alterne entre o tema claro e o Vampire no rodapé. O painel também mostra o tempo aberto, o tempo acumulado e o uso de memória. Em **Sobre**, você pode registrar amostras de RAM para comparar cenários.
- **Recuperação automática.** Quando ativada, tenta abrir novamente uma página que falhou ao carregar e reage ao aviso oficial de atualização do jogo.

### Farm por conta

| Função | Como funciona |
| --- | --- |
| **Verificação e troca de caça** | Use **Verificar caça** ou habilite a troca automática por XP/h, ouro/h, shiny/h ou lucro. A troca espera o jogo liberar a saída do combate. Quando o ranking permite comparar duas caças, a troca pede pelo menos 8% de ganho. O modo lucro compara medições já feitas pelo Deck. |
| **Prey** | Considera as cartelas ativas na análise. O gerenciamento opcional pode usar roletadas gratuitas e escolher um alvo quando o ganho estimado atingir o limite. Cartelas de Spawn ficam para decisão manual. |
| **Captura acessível** | Ao ativar, o Deck usa o controle de captura do jogo para solicitar um lançamento por oportunidade. Você escolhe a Pokébola no Deck ou segue a seleção do jogo. |
| **Estoque e reposição** | Acompanhe poções e Pokébolas. Ligue ou desligue a reposição por item no botão **ON/OFF** e ajuste estoque mínimo, lote, reserva de ouro e teto de preço. |

Ao consultar o [guia de caça](https://pokeidleguide.io/#hunt), o Deck envia a ficha do Pokémon ativo e o nível do treinador. O jogo decide o resultado de capturas e confirma as ações realizadas.

## Capturas de tela

### Multitela

<img width="1911" height="1075" alt="image" src="https://github.com/user-attachments/assets/89333bc7-4309-416e-a18f-c51f876e2454" />

### Painel de Farm

<img width="1912" height="1077" alt="image" src="https://github.com/user-attachments/assets/73c4d41b-855b-4e4c-babd-150c558c438b" />

## Executar pelo código-fonte

Com Node.js 22.12 ou superior e pnpm 10, rode na pasta do projeto:

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm check
pnpm start
```

O Electron pode baixar o binário da versão fixada na primeira execução. Os perfis e as preferências ficam no armazenamento local do aplicativo.

## Comunidade e licença

Encontrou um bug ou tem uma sugestão? Abra uma [issue no GitHub](https://github.com/All4ce/PokeIdle-Deck/issues).

O código do Deck é distribuído sob a [licença MIT](LICENSE). Este é um projeto independente, feito por fãs e sem afiliação com Nintendo, Game Freak, Creatures Inc. ou The Pokémon Company. Pokémon e seus elementos pertencem a seus respectivos titulares.

**Feito no Brasil, de fãs para fãs. 🇧🇷**
