/**
 * Espelho do Conta Azul → tabelas que o Hub lê (`sales`, `direct_sales`,
 * `ca_receita`).
 *
 * ## A regra de segurança deste arquivo
 *
 * Toda escrita carrega `origem = 'conta_azul'` e **todo apagamento filtra por
 * ela**. Nenhuma linha lançada à mão pode ser tocada por este código, nem por
 * engano: o pedido foi explícito — não pode afetar nada do que já existe e
 * funciona. Se você mexer aqui, mantenha essa invariante.
 *
 * ## Por que apaga e regrava, em vez de só inserir
 *
 * Uma venda cancelada no Conta Azul muda de situação, mas a linha já está
 * gravada aqui. Reprocessar só o que mudou **não desfaz o que já foi gravado**.
 * Apagar a janela (sempre com o filtro de origem) e regravar resolve
 * cancelamento, item removido e reclassificação com o mesmo mecanismo, e é
 * idempotente por construção.
 *
 * ## Precedência da classificação: item ANTES de categoria
 *
 * A categoria (`1.5 - MATRÍCULA UNICIVE`) resolve quase tudo e é o que separa
 * matrícula de mensalidade. Mas ela não diz a SÉRIE do Colégio, e venda que
 * nasce no site chega **sem categoria nenhuma** — medido: 97% e 100% das vendas
 * de novembro de dois vendedores. Então o item tem a palavra final quando está
 * classificado, e a categoria é a rede embaixo.
 */
import { supabaseAdmin } from "@/lib/supabase";
import { buListOf, listSellers } from "@/lib/data";
import { categoriaDecide } from "./categoriaReceita";
import { situacaoConta } from "./config";
import { lerPorChaves, lerTudo } from "./ler";
import { LINHAS_VENDEDOR, linhaValida } from "./linhas";
import { palpitarCategoria } from "./sugestao";
import { nomeDoCA } from "./nomes";
import { OVERRIDE_POR_VENDA } from "./overrides";

type Destino = "vendedor" | "canal_direto" | "grupo" | "pendente";

interface MapaLinha {
  nome?: string | null;
  bu: string | null;
  product_line: string | null;
  conta_vendedor: boolean;
  ignorar: boolean;
}

export interface ResultadoNormalizacao {
  vendasConsideradas: number;
  paraSales: number;
  paraDireto: number;
  paraGrupo: number;
  /** Itens sem classificação: não viram faturamento em lugar nenhum. */
  pendentes: number;
  valorPendente: number;
  /** Linhas que contam para vendedor mas chegaram sem vendedor mapeado. */
  semDono: number;
  valorSemDono: number;
  /** Linhas que acharam dono pela BU, por ela ter um vendedor só (ver `donoDaBu`). */
  herdadosPelaBu: number;
  valorHerdado: number;
  /** Linhas cujo vendedor veio de `./overrides.ts`, não do Conta Azul. */
  forcados: number;
  valorForcado: number;
  ignorados: number;
  linhaInvalida: number;
  /** Linhas gravadas em `ca_linha_receita` (receita por categoria do Conta Azul). */
  paraLinha: number;
  /** A tabela `ca_linha_receita` ainda nao existe (rodar supabase/ca-03-linha-receita.sql). */
  linhaReceitaAusente?: boolean;
}

const vazio = (): ResultadoNormalizacao => ({
  vendasConsideradas: 0,
  paraSales: 0,
  paraDireto: 0,
  paraGrupo: 0,
  pendentes: 0,
  valorPendente: 0,
  semDono: 0,
  valorSemDono: 0,
  herdadosPelaBu: 0,
  valorHerdado: 0,
  forcados: 0,
  valorForcado: 0,
  ignorados: 0,
  linhaInvalida: 0,
  paraLinha: 0,
});

/**
 * Regrava a janela `[de, ate]` a partir do espelho.
 *
 * Só mexe em linhas `origem = 'conta_azul'`. As manuais do mesmo período ficam
 * exatamente como estão — é isso que mantém o dashboard atual intacto.
 */
export async function normalizarJanela(de: string, ate: string): Promise<ResultadoNormalizacao> {
  const r = vazio();

  // ---- 1. Lê o espelho da janela -----------------------------------------
  /**
   * PAGINADO. `.limit(20000)` não levanta o teto: o PostgREST corta em 1.000 e
   * não avisa. Em 11/11/2026 esta leitura devolvia 1.000 de 1.546 vendas e a
   * normalização perdia 35% do faturamento em silêncio.
   */
  type VendaJanela = {
    ca_id: string;
    data: string;
    situacao: string | null;
    versao: number | null;
    cliente_ca_id: string | null;
    vendedor_ca_id: string | null;
    categoria_ca_id: string | null;
    categoria_evento_ca_id?: string | null;
  };
  const COLUNAS = "ca_id, data, situacao, versao, cliente_ca_id, vendedor_ca_id, categoria_ca_id";
  const janela = (q: unknown) => (q as never as { gte: Function }).gte("data", de).lte("data", ate);
  // Uma leitura só, já com a categoria do evento (era uma segunda leitura da mesma janela).
  // Se a coluna ainda não existir, cai na leitura sem ela — mesmo comportamento de antes.
  let comEventoLido = true;
  const vendasRaw = await lerTudo<VendaJanela>("ca_vendas", `${COLUNAS}, categoria_evento_ca_id`, { filtrar: janela }).catch(
    () => {
      comEventoLido = false;
      return lerTudo<VendaJanela>("ca_vendas", COLUNAS, { filtrar: janela });
    },
  );
  const vendas = vendasRaw.filter((v) => situacaoConta(v.situacao));
  r.vendasConsideradas = vendas.length;

  /**
   * A categoria do EVENTO FINANCEIRO de cada venda, em leitura SEPARADA.
   *
   * Por que não junto do `select` acima: se a coluna ainda não existir (SQL
   * `ca-05-categoria-evento.sql` por rodar), um `select` que a inclua falha e
   * derruba a normalização inteira. Aqui, se faltar, o mapa fica vazio e tudo se
   * comporta como antes.
   *
   * ⚠️ Vale SÓ para a receita por categoria (Gestão à Vista). `sales` — meta e
   * comissão — continua saindo de `categoria_ca_id`, a categoria da VENDA: as 247
   * vendas cujo recebível diz EVENTOS CPPEM e cuja venda diz TURMAS PRESENCIAIS
   * mudariam de crédito se os dois caminhos trocassem juntos. Ver `./recebido.ts`.
   */
  const categoriaDoEvento = new Map<string, string>();
  if (comEventoLido) {
    for (const v of vendasRaw) if (v.categoria_evento_ca_id) categoriaDoEvento.set(v.ca_id, v.categoria_evento_ca_id);
  }

  const vendaIds = vendas.map((v) => v.ca_id as string);
  const itensRaw = await lerPorChaves<Record<string, unknown>>(
    "ca_venda_itens",
    "ca_id, venda_ca_id, item_ca_id, nome, quantidade, valor",
    "venda_ca_id",
    vendaIds,
  );
  const itens = itensRaw.map((it) => ({
    ca_id: it.ca_id as string,
    venda_ca_id: it.venda_ca_id as string,
    item_ca_id: (it.item_ca_id as string) ?? null,
    nome: (it.nome as string) ?? null,
    quantidade: Number(it.quantidade ?? 1),
    valor: Number(it.valor ?? 0),
  }));

  // ---- 2. Mapas ----------------------------------------------------------
  const mapaRaw = await lerTudo<Record<string, unknown>>(
    "ca_mapa_receita",
    "ca_tipo, ca_id, ca_nome, bu, product_line, conta_vendedor, ignorar",
  );
  const mapaCategoria = new Map<string, MapaLinha>();
  const mapaItem = new Map<string, MapaLinha>();
  for (const m of mapaRaw) {
    const linha: MapaLinha = {
      nome: (m.ca_nome as string) ?? null,
      bu: (m.bu as string) ?? null,
      product_line: (m.product_line as string) ?? null,
      conta_vendedor: !!m.conta_vendedor,
      ignorar: !!m.ignorar,
    };
    (m.ca_tipo === "item" ? mapaItem : mapaCategoria).set(m.ca_id as string, linha);
  }

  const vendRaw = await lerTudo<Record<string, unknown>>(
    "ca_vendedores",
    "ca_vendedor_id, ca_nome, destino, seller_id",
    { ordenarPor: "ca_vendedor_id" },
  );
  // O nome do vendedor do Hub e o do Conta Azul: acompanha qualquer mudanca de la.
  try {
    const atuais = new Map((await listSellers()).map((x) => [x.id, x.name]));
    for (const v of vendRaw) {
      if (v.destino !== "vendedor" || !v.seller_id) continue;
      const nome = nomeDoCA(v.ca_nome as string | null);
      if (nome && atuais.get(v.seller_id as string) !== nome) {
        await supabaseAdmin.from("sellers").update({ name: nome }).eq("id", v.seller_id as string);
      }
    }
  } catch (e) {
    console.error("sincronizar nomes dos vendedores falhou:", (e as Error).message);
  }
  const mapaVendedor = new Map<string, { destino: Destino; seller_id: string | null }>();
  for (const v of vendRaw)
    mapaVendedor.set(v.ca_vendedor_id as string, {
      destino: (v.destino as Destino) ?? "pendente",
      seller_id: (v.seller_id as string) ?? null,
    });

  /**
   * O dono da BU: para quem vai a linha que conta para vendedor e chegou sem
   * vendedor que o Hub reconheça.
   *
   * ## Por que a regra é "a BU tem UM vendedor ativo"
   *
   * Matrícula do Colégio quase toda é lançada no Conta Azul pela DIRETORIA, que
   * não é vendedora — então a linha conta para alguém e não achava ninguém, e
   * ficava parada em "sem dono". Só que matrícula do Colégio **é** da pessoa do
   * Colégio: o valor quem manda é o Conta Azul, e distribuir é o que falta.
   *
   * A regra não escolhe entre pessoas. Ela só age onde não há escolha a fazer:
   * BU com exatamente um vendedor ativo. Medido em 11/11/2026 — Colégio: só a
   * Giovana, então as 8 matrículas da DIRETORIA (R$ 3.702) vão para ela. CPPEM
   * tem 3 ativos e Unicive 3, então os R$ 12.408 da DIRETORIA no CPPEM
   * continuam em "sem dono", visíveis, esperando alguém dizer de quem são.
   *
   * O modo de falhar é o certo: no dia em que o Colégio ganhar um segundo
   * vendedor, a herança para de valer e o valor volta a aparecer em "sem dono"
   * na tela — em vez de continuar caindo no painel de quem não vendeu.
   */
  const donoDaBu = new Map<string, string>();
  {
    const ativos = await listSellers({ onlyActive: true });
    const porBu = new Map<string, string[]>();
    for (const sel of ativos) {
      for (const bu of buListOf(sel)) {
        porBu.set(bu, [...(porBu.get(bu) ?? []), sel.id]);
      }
    }
    for (const [bu, ids] of porBu) if (ids.length === 1) donoDaBu.set(bu, ids[0]);
  }

  // Venda sem categoria (nasce no site): a categoria vem do HISTORICO do item —
  // a que ele mais teve em outras vendas. Automatico: ninguem liga item a nada.
  const vendasSemCategoria = new Set(vendas.filter((v) => !v.categoria_ca_id).map((v) => v.ca_id as string));
  const itensSemCategoria = [
    ...new Set(itens.filter((it) => vendasSemCategoria.has(it.venda_ca_id) && it.item_ca_id).map((it) => it.item_ca_id as string)),
  ];
  const categoriaDoItem = itensSemCategoria.length
    ? await categoriaDominantePorItem(itensSemCategoria)
    : new Map<string, string>();

  // ---- 3. Classifica cada item -------------------------------------------
  const paraLinha: Record<string, unknown>[] = [];
  const paraSales: Record<string, unknown>[] = [];
  const paraDireto: Record<string, unknown>[] = [];
  const paraGrupo: Record<string, unknown>[] = [];

  const porVenda = new Map<string, typeof itens>();
  for (const it of itens) {
    const lista = porVenda.get(it.venda_ca_id) ?? [];
    lista.push(it);
    porVenda.set(it.venda_ca_id, lista);
  }

  for (const v of vendas) {
    const vid = v.ca_id as string;
    const lista = porVenda.get(vid) ?? [];
    const vend = v.vendedor_ca_id ? mapaVendedor.get(v.vendedor_ca_id as string) : undefined;
    const destino: Destino = vend?.destino ?? "pendente";
    const catMapa = v.categoria_ca_id ? mapaCategoria.get(v.categoria_ca_id as string) : undefined;

    for (const it of lista) {
      /**
       * ⚠️ `ca_venda_itens.valor` é o preço UNITÁRIO, não o total da linha.
       *
       * Provado em 2026-11-23: um item x50 a R$ 0,96 numa venda de R$ 48,00. Já
       * `sales.valor` do lançamento à mão sempre foi o TOTAL — o modal pede
       * "Valor da venda", não preço unitário. A mesma coluna com dois
       * significados fazia o painel contar R$ 0,96 onde entraram R$ 48,00.
       *
       * A conversão mora AQUI, na fronteira, e não nos ~12 pontos que somam
       * `valor` espalhados por `data.ts` e `gav.ts`: dali para dentro, `valor`
       * quer dizer uma coisa só. `quantidade` segue sendo a contagem, que é o
       * que as BUs de meta por quantidade usam.
       */
      const qtdLinha = Math.max(1, Math.round(it.quantidade || 1));
      const totalLinha = it.valor * qtdLinha;

      // ---- Receita por CATEGORIA DO CONTA AZUL (alimenta a Gestao a Vista) ----
      // Vale para TODO item que conta como faturamento, tenha ou nao linha no
      // Hub. BU e "conta p/ vendedor" saem da categoria (mapa, ou o palpite pelo
      // nome enquanto ninguem classificou); item classificado a mao manda.
      {
        // A do EVENTO primeiro: é por ela que o DRE e o Faturamento do Jarvis
        // dividem a receita, e é esta linha que alimenta a Gestão à Vista.
        const catId =
          categoriaDoEvento.get(v.ca_id as string) ??
          (v.categoria_ca_id as string | null) ??
          (it.item_ca_id ? categoriaDoItem.get(it.item_ca_id) ?? null : null);
        const catMapa2 = catId ? mapaCategoria.get(catId) : undefined;
        const itMapa2 = it.item_ca_id ? mapaItem.get(it.item_ca_id) : undefined;
        const nome = catMapa2?.nome || (catId ? `Categoria ${catId.slice(0, 8)}` : "Sem categoria no Conta Azul");
        const palpite = !catMapa2?.bu && !catMapa2?.ignorar ? palpitarCategoria(catMapa2?.nome ?? null) : null;
        // Eventos e Rematricula: a categoria classificada vale mais que o item.
        const pelaCategoria = !!catMapa2?.bu && categoriaDecide(catMapa2.nome);
        const itemFechado = !pelaCategoria && !!(itMapa2 && (itMapa2.ignorar || itMapa2.product_line));
        const ignorarFato = itemFechado ? itMapa2!.ignorar : !!(catMapa2?.ignorar || palpite?.ignorar);
        if (!ignorarFato) {
          const buFato = (itemFechado ? itMapa2!.bu : catMapa2?.bu || palpite?.bu) || null;
          const contaFato = itemFechado
            ? itMapa2!.conta_vendedor
            : catMapa2?.bu
              ? catMapa2.conta_vendedor
              : (palpite?.conta_vendedor ?? false);
          let origem: "vendedores" | "direto" | "diretoria" = "diretoria";
          let sellerFato: string | null = null;
          let semDono = false;
          if (contaFato) {
            /**
             * O override por venda vale AQUI TAMBÉM, e antes do destino.
             *
             * Esta decisão alimenta `ca_linha_receita` (a Gestão à Vista) e a
             * de baixo alimenta `sales` (a meta do vendedor). São dois
             * caminhos para a mesma venda: sem o override nos dois, as 8 do
             * EBK Unicive contariam para a dupla na meta e apareceriam como
             * canal direto no faturamento — a mesma venda com dois donos,
             * dependendo da tela. Ver `./overrides.ts`.
             */
            const forcadoLinha = OVERRIDE_POR_VENDA.get(vid);
            if (forcadoLinha) {
              origem = "vendedores";
              sellerFato = forcadoLinha;
            } else if (destino === "vendedor" && vend?.seller_id) {
              origem = "vendedores";
              sellerFato = vend.seller_id;
            } else if (destino === "canal_direto") {
              origem = "direto";
            } else {
              const herdeiro = buFato ? donoDaBu.get(buFato) : undefined;
              if (herdeiro) {
                origem = "vendedores";
                sellerFato = herdeiro;
              } else semDono = true;
            }
          }
          paraLinha.push({
            ca_venda_id: vid,
            ca_item_id: it.ca_id,
            sale_date: v.data as string,
            valor: totalLinha,
            quantidade: qtdLinha,
            categoria_id: catId,
            categoria_nome: nome,
            bu: buFato,
            origem,
            seller_id: sellerFato,
            sem_dono: semDono,
          });
        }
      }

      // Item tem a palavra final quando classificado; categoria é a rede embaixo.
      const itMapa = it.item_ca_id ? mapaItem.get(it.item_ca_id) : undefined;
      let escolhido: MapaLinha | undefined =
        itMapa && !itMapa.ignorar && itMapa.product_line
          ? itMapa
          : itMapa?.ignorar
            ? itMapa
            : catMapa;

      // Eventos e Rematricula: o item da a linha (a serie), a categoria diz se conta.
      if (escolhido && catMapa?.bu && categoriaDecide(catMapa.nome)) {
        escolhido = { ...escolhido, conta_vendedor: catMapa.conta_vendedor, ignorar: catMapa.ignorar };
      }

      if (!escolhido || escolhido.ignorar) {
        if (escolhido?.ignorar) r.ignorados++;
        else {
          r.pendentes++;
          r.valorPendente += totalLinha;
        }
        continue;
      }
      if (!escolhido.product_line) {
        r.pendentes++;
        r.valorPendente += totalLinha;
        continue;
      }

      const base = {
        sale_date: v.data as string,
        product_line: escolhido.product_line,
        valor: totalLinha,
        quantidade: qtdLinha,
        origem: "conta_azul" as const,
        ca_venda_id: vid,
        ca_item_id: it.ca_id,
        ca_versao: (v.versao as number) ?? null,
      };

      // Não conta para vendedor (mensalidade, repasse, fardamento, livros,
      // eventos do Colégio): receita do GRUPO, fora de `sales` por desenho.
      if (!escolhido.conta_vendedor) {
        // Vale a linha do vendedor OU uma linha só-do-grupo (ver ./linhas.ts).
        // Sem esta checagem, um id digitado errado no mapa viraria uma linha
        // de receita inventada que ninguém reconhece no painel.
        if (!linhaValida(escolhido.product_line, false)) {
          r.linhaInvalida++;
          continue;
        }
        paraGrupo.push({
          ca_venda_id: vid,
          ca_item_id: it.ca_id,
          sale_date: base.sale_date,
          bu: escolhido.bu,
          product_line: escolhido.product_line,
          valor: totalLinha,
          quantidade: qtdLinha,
          conta_vendedor: false,
          cliente_ca_id: (v.cliente_ca_id as string) ?? null,
          vendedor_ca_id: (v.vendedor_ca_id as string) ?? null,
          ca_versao: (v.versao as number) ?? null,
        });
        continue;
      }

      // Daqui para baixo a linha CONTA para vendedor.
      if (!LINHAS_VENDEDOR.has(escolhido.product_line)) {
        // Linha desconhecida nunca entra em `sales`: `buFromProductLine()` a
        // mandaria para o CPPEM sem avisar ninguém.
        r.linhaInvalida++;
        continue;
      }

      /**
       * O override vem ANTES de `destino` de propósito.
       *
       * O caso que o criou é exatamente uma venda cujo `destino` é
       * `canal_direto` e cujo valor é de uma dupla de vendedores — se a
       * consulta viesse depois, o `canal_direto` ganharia e o override nunca
       * dispararia. Ver `./overrides.ts` para por que o Conta Azul não
       * consegue mais corrigir isso na origem.
       */
      const forcado = OVERRIDE_POR_VENDA.get(vid);
      if (forcado) {
        r.forcados++;
        r.valorForcado += totalLinha;
        paraSales.push({ ...base, seller_id: forcado });
        continue;
      }

      if (destino === "vendedor" && vend?.seller_id) {
        paraSales.push({ ...base, seller_id: vend.seller_id });
        continue;
      }
      if (destino === "canal_direto") {
        paraDireto.push({ ...base, channel: "direto" });
        continue;
      }
      // 'grupo' e 'pendente': conta para vendedor, mas não há vendedor.
      // Se a BU tem um vendedor só, é dele — não há a quem mais ser.
      const herdeiro = escolhido.bu ? donoDaBu.get(escolhido.bu) : undefined;
      if (herdeiro) {
        r.herdadosPelaBu++;
        r.valorHerdado += totalLinha;
        paraSales.push({ ...base, seller_id: herdeiro });
        continue;
      }

      // Sem herdeiro: fica visível em "sem dono" em vez de sumir.
      r.semDono++;
      r.valorSemDono += totalLinha;
      paraGrupo.push({
        ca_venda_id: vid,
        ca_item_id: it.ca_id,
        sale_date: base.sale_date,
        bu: escolhido.bu,
        product_line: escolhido.product_line,
        valor: totalLinha,
        quantidade: qtdLinha,
        conta_vendedor: true,
        cliente_ca_id: (v.cliente_ca_id as string) ?? null,
        vendedor_ca_id: (v.vendedor_ca_id as string) ?? null,
        ca_versao: (v.versao as number) ?? null,
      });
    }
  }

  // ---- 4. Troca a janela -------------------------------------------------
  // ⚠️ `.eq("origem", "conta_azul")` em TODOS os deletes. Sem ele, este bloco
  // apagaria o faturamento lançado à mão do mês inteiro.
  const limpar = async (tabela: "sales" | "direct_sales") => {
    const { error } = await supabaseAdmin
      .from(tabela)
      .delete()
      .eq("origem", "conta_azul")
      .gte("sale_date", de)
      .lte("sale_date", ate);
    if (error) throw new Error(`limpar ${tabela}: ${error.message}`);
  };
  await limpar("sales");
  await limpar("direct_sales");
  {
    const { error } = await supabaseAdmin.from("ca_receita").delete().gte("sale_date", de).lte("sale_date", ate);
    if (error) throw new Error(`limpar ca_receita: ${error.message}`);
  }

  /**
   * ⚠️ Apaga também PELA VENDA, não só pela data.
   *
   * Venda que muda de data no Conta Azul deixa a linha antiga fora da janela.
   * Em 14/12/2026 a venda 1796318452 foi de 04/12 para 14/12: a linha de 04/12
   * sobrou, a regravação bateu na chave (ca_venda_id, ca_item_id) e — como o
   * delete da janela já tinha rodado — `sales` ficou vazio de 07/12 em diante a
   * cada empurrão de 15 min.
   */
  const idsJanela = [...new Set(vendasRaw.map((v) => v.ca_id as string))];
  const limparPorVenda = async (tabela: string, soContaAzul: boolean) => {
    for (let i = 0; i < idsJanela.length; i += 300) {
      let q = supabaseAdmin.from(tabela).delete().in("ca_venda_id", idsJanela.slice(i, i + 300));
      if (soContaAzul) q = q.eq("origem", "conta_azul");
      const { error } = await q;
      if (error) throw new Error(`limpar ${tabela} por venda: ${error.message}`);
    }
  };
  await limparPorVenda("sales", true);
  await limparPorVenda("direct_sales", true);
  await limparPorVenda("ca_receita", false);

  // `sales` (meta/comissao) grava ANTES da receita por categoria: se a Gestao a
  // Vista falhar, o painel dos vendedores nao fica vazio junto.
  const inserir = async (tabela: string, linhas: Record<string, unknown>[]) => {
    for (let i = 0; i < linhas.length; i += 500) {
      const { error } = await supabaseAdmin.from(tabela).insert(linhas.slice(i, i + 500));
      if (error) throw new Error(`inserir ${tabela}: ${error.message}`);
    }
  };
  await inserir("sales", paraSales);
  await inserir("direct_sales", paraDireto);
  await inserir("ca_receita", paraGrupo);

  // Receita por categoria do Conta Azul. Se a tabela ainda nao existe (SQL
  // ca-03 por rodar), nao derruba o resto da normalizacao: so avisa.
  {
    const del = await supabaseAdmin.from("ca_linha_receita").delete().gte("sale_date", de).lte("sale_date", ate);
    if (del.error) {
      r.linhaReceitaAusente = true;
      console.error("ca_linha_receita indisponivel:", del.error.message);
    } else {
      await limparPorVenda("ca_linha_receita", false);
      for (let i = 0; i < paraLinha.length; i += 500) {
        const { error } = await supabaseAdmin.from("ca_linha_receita").insert(paraLinha.slice(i, i + 500));
        if (error) throw new Error(`inserir ca_linha_receita: ${error.message}`);
      }
      r.paraLinha = paraLinha.length;
    }
  }

  r.paraSales = paraSales.length;
  r.paraDireto = paraDireto.length;
  r.paraGrupo = paraGrupo.length;
  return r;
}

/**
 * A categoria que cada ITEM mais teve em vendas que TEM categoria.
 *
 * Venda que nasce no site chega sem categoria; o item, porem, costuma estar
 * categorizado em milhares de outras vendas. Cache de 1h por item.
 *
 * Egress (dez/2026): antes lia TODAS as vendas e TODOS os itens a cada
 * empurrao de 15 min. Agora le so o historico dos itens pedidos (os que
 * aparecem em venda sem categoria) — o resultado e o mesmo para eles.
 */
const cacheCategoriaItem = new Map<string, { em: number; cat: string | null }>();
async function categoriaDominantePorItem(itemIds: string[]): Promise<Map<string, string>> {
  const agora = Date.now();
  const faltam = itemIds.filter((id) => {
    const c = cacheCategoriaItem.get(id);
    return !c || agora - c.em >= 3_600_000;
  });
  if (faltam.length) {
    const historico = await lerPorChaves<{ venda_ca_id: string; item_ca_id: string | null }>(
      "ca_venda_itens",
      "ca_id, venda_ca_id, item_ca_id",
      "item_ca_id",
      faltam,
    );
    const vendaIds = [...new Set(historico.map((h) => h.venda_ca_id))];
    const vendasCat = await lerPorChaves<{ ca_id: string; categoria_ca_id: string | null }>(
      "ca_vendas",
      "ca_id, categoria_ca_id",
      "ca_id",
      vendaIds,
    );
    const catDaVenda = new Map(
      vendasCat.filter((v) => v.categoria_ca_id).map((v) => [v.ca_id, v.categoria_ca_id as string]),
    );
    const cont = new Map<string, Map<string, number>>();
    for (const it of historico) {
      const cat = catDaVenda.get(it.venda_ca_id);
      if (!cat || !it.item_ca_id) continue;
      const m = cont.get(it.item_ca_id) ?? new Map<string, number>();
      m.set(cat, (m.get(cat) ?? 0) + 1);
      cont.set(it.item_ca_id, m);
    }
    for (const id of faltam) {
      const m = cont.get(id);
      cacheCategoriaItem.set(id, { em: agora, cat: m ? [...m].sort((a, b) => b[1] - a[1])[0][0] : null });
    }
  }
  const mapa = new Map<string, string>();
  for (const id of itemIds) {
    const cat = cacheCategoriaItem.get(id)?.cat;
    if (cat) mapa.set(id, cat);
  }
  return mapa;
}
