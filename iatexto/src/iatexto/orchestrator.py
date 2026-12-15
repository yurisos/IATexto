from __future__ import annotations
from abc import ABC, abstractmethod
from collections.abc import Callable, Iterable, Mapping
from pathlib import Path
from typing import Any, ClassVar
from iatexto._artifacts import (
    JOBLIB_COMPRESS_LEVEL,
    StageManifest,
    has_stage_artifacts,
    prune_unlisted,
    read_manifest,
    read_value,
    write_manifest,
    write_value,
)
from iatexto.config import IATextoConfig

# Orquestrador do pipeline + os primitivos do DAG que ele consome.
#
# Este módulo é a esteira inteira: define o que é um ``Stage`` (a
# unidade atômica), o que é um ``Context`` (o bus de dados entre
# stages) e o ``Orchestrator`` que conhece a ordem canônica
# ``load → preprocess → vectorize → embed → model`` e dirige a
# sequência. Stage e Context só fazem sentido junto do Orchestrator
# que os roda, então vivem aqui também.
#
# Racional do modelo DAG
# ----------------------
#
# No modelo DAG, cada ``Stage`` declara dois conjuntos:
#
# - ``inputs``: as chaves que lê do ``Context``;
# - ``outputs``: as chaves que adiciona ao ``Context``.
#
# O método ``run(context)`` recebe apenas o que pediu via contexto.
# Não importa seus vizinhos, não olha o estado interno deles e não
# muta nenhum objeto compartilhado — ``Context`` é imutável, e
# ``run`` retorna um *novo* mapping que o ``Orchestrator`` mescla
# em um *novo* contexto.
#
# Resultado:
#
# - Stages podem ser **executados individualmente** com um contexto
#   feito à mão.
# - Stages podem ser **trocados** (ex.: substituir ``EmbedStage``
#   por um backend diferente) sem tocar nos vizinhos.
# - Stages podem ser **type-checados** independentemente porque seu
#   contrato é explícito.
# - O ``Orchestrator`` é o único lugar que conhece a topologia.
#
# Stages concretos vivem em
# ``iatexto.steps.stepN_xxx.step_orchestration``.


# As classes ``XStage`` concretas vivem em
# ``iatexto.steps.stepN_xxx.step_orchestration`` e cada uma importa
# ``Stage`` (a ABC definida abaixo). Importar aqui no topo gera ciclo
# durante o load do módulo (orchestrator → step_orchestration → Stage
# ainda não definido). Fazemos o import lazy dentro de
# ``Orchestrator.__init__`` — Stage já está completamente definido
# nesse momento.


# --------------------------------------------------------------------- #
# Primitivos do DAG: StageError, Context, Stage                          #
# --------------------------------------------------------------------- #


# Levantado quando um stage não consegue satisfazer seu contrato declarado.
class StageError(Exception):
    pass


# Carrier imutável em forma de dict para outputs de stage.
#
# O contrato é intencionalmente minúsculo: leitura por chave
# (``ctx["foo"]`` ou ``ctx.get("foo", default)``), iteração de
# chaves (``"foo" in ctx``, ``ctx.keys()``) e produção de um
# contexto estendido via :meth:`merged_with`. Mutação não é exposta
# — cada transição de stage cria um novo ``Context``.
#
# O armazenamento interno é um ``dict`` puro; copiamos na construção
# para que chamadores externos não possam injetar mutações segurando
# uma referência ao mapping original.
class Context:
    __slots__ = ("_data",)

    def __init__(self, data: Mapping[str, Any] | None = None) -> None:
        self._data: dict[str, Any] = dict(data) if data else {}

    def __getitem__(self, key: str) -> Any:
        return self._data[key]

    def __contains__(self, key: object) -> bool:
        return key in self._data

    def __repr__(self) -> str:
        return f"Context({sorted(self._data.keys())})"

    def get(self, key: str, default: Any = None) -> Any:
        return self._data.get(key, default)

    def keys(self) -> set[str]:
        return set(self._data.keys())

    # Retorna um *novo* Context com ``additions`` sobreposto.
    #
    # A instância original não é mutada. ``additions`` pode
    # sobrescrever chaves existentes — por convenção isso é raro e
    # normalmente sinal de que o pipeline está fazendo algo não
    # pretendido.
    def merged_with(self, additions: Mapping[str, Any]) -> Context:
        return Context({**self._data, **additions})


# Variante de Context com leitura sob demanda do disco. Mesma interface
# pública (``__getitem__``, ``get``, ``keys``, ``__contains__``); o que
# muda é que os valores não estão em memória até a primeira leitura.
#
# Cada chave "lazy" carrega um ``loader`` (Callable[[], Any]) — função
# que abre o arquivo de artifact correspondente e retorna o objeto. O
# resultado é cacheado in-place; leituras subsequentes são instantâneas.
# Chaves "eager" (passadas como ``data``) coexistem normalmente — útil
# pra mesclar resultados de stages que rodam in-memory com stages
# restaurados do disco.
#
# ``keys()`` retorna a UNIÃO de eager + lazy. ``__contains__`` idem.
# ``merged_with`` retorna um LazyContext preservando loaders ainda não
# acessados — evita forçar I/O de artefatos que stages downstream
# não precisam (ex.: arrays de embed não lidos pelo model stage).
class LazyContext(Context):
    __slots__ = ("_loaders",)

    def __init__(
        self,
        data: Mapping[str, Any] | None = None,
        loaders: Mapping[str, Callable[[], Any]] | None = None,
    ) -> None:
        super().__init__(data)
        self._loaders: dict[str, Callable[[], Any]] = dict(loaders) if loaders else {}

    def __getitem__(self, key: str) -> Any:
        if key in self._data:
            return self._data[key]
        loader = self._loaders.get(key)
        if loader is None:
            raise KeyError(key)
        # Materializa + cacheia. Próximas leituras pegam direto de
        # ``_data``. O loader não é descartado pra que test_restore
        # possa observar que a chave era lazy.
        value = loader()
        self._data[key] = value
        return value

    def __contains__(self, key: object) -> bool:
        return key in self._data or key in self._loaders

    def get(self, key: str, default: Any = None) -> Any:
        if key in self._data:
            return self._data[key]
        if key in self._loaders:
            return self[key]  # dispara o loader
        return default

    def keys(self) -> set[str]:
        return set(self._data.keys()) | set(self._loaders.keys())

    def merged_with(self, additions: Mapping[str, Any]) -> LazyContext:
        # Mescla os novos outputs sem forçar a carga de loaders
        # ainda não acessados. Os valores que stage.run leu já foram
        # cacheados em _data durante o acesso; os demais ficam lazy
        # para evitar I/O desnecessário (ex.: arrays de embed que
        # model não precisa são deixados no disco até alguém pedi-los).
        new_data = {**self._data, **additions}
        new_loaders = {k: v for k, v in self._loaders.items() if k not in new_data}
        return LazyContext(new_data, new_loaders)

    # Marca uma chave como pendente de carga. Não dispara IO.
    def add_loader(self, key: str, loader: Callable[[], Any]) -> None:
        self._loaders[key] = loader


# Um único passo do pipeline.
#
# Subclasses declaram ``inputs`` e ``outputs`` como sets de nível
# de classe de chaves de contexto, e implementam :meth:`run`. O
# orquestrador chama :meth:`run` com um contexto que contém pelo
# menos as entradas declaradas; o mapping retornado precisa conter
# pelo menos as saídas declaradas.
#
# O atributo ``name`` tem default para o nome da classe e é usado
# pelo orquestrador para mensagens de erro.
class Stage(ABC):
    inputs: ClassVar[set[str]] = set()
    outputs: ClassVar[set[str]] = set()

    @property
    def name(self) -> str:
        return type(self).__name__

    # Executa o stage.
    #
    # Args:
    #     ctx: contexto read-only com ao menos cada chave listada em
    #         ``self.inputs``.
    #
    # Returns:
    #     Um mapping com ao menos cada chave listada em
    #     ``self.outputs``. Chaves extras são permitidas e serão
    #     mescladas ao contexto para stages downstream.
    #
    # Raises:
    #     StageError: se o stage não consegue completar (ex.: um
    #         valor de entrada está malformado mesmo presente).
    @abstractmethod
    def run(self, ctx: Context) -> Mapping[str, Any]:
        pass

    # Chaves de ``outputs`` que são projeção exata de outra chave do
    # mesmo stage — a coluna de um DataFrame que já vai a disco, por
    # exemplo. Não são persistidas: ``derived_loaders`` as reconstrói na
    # leitura, pelo mesmo caminho que o ``run`` usou para produzi-las.
    #
    # Gravá-las custava o dobro do disco para guardar o mesmo dado duas
    # vezes, e abria a porta para as duas cópias divergirem.
    derived_outputs: frozenset[str] = frozenset()

    # Chaves de ``outputs`` que valem só para a sessão e nunca vão a
    # disco: um caminho absoluto, por exemplo, que deixa de valer quando
    # o projeto é duplicado ou muda de pasta. Quem restaura do disco as
    # semeia no contexto (``Orchestrator.restore_from``).
    session_outputs: frozenset[str] = frozenset()

    # Nível de compressão das chaves gravadas em joblib. Stages cujo
    # artefato é regravado com frequência trocam disco por tempo.
    joblib_compress: int = JOBLIB_COMPRESS_LEVEL

    # Chaves de ``outputs`` que só o próprio stage consome durante a
    # execução e que nenhum caminho de consulta relê depois. Vão a disco
    # normalmente, mas são devolvidas ao estado lazy assim que o stage é
    # persistido — ficar na RAM até a eviction não serve a ninguém.
    #
    # Quem precisar de uma delas depois lê a chave normalmente; o custo
    # é uma leitura de disco na primeira vez.
    transient_outputs: frozenset[str] = frozenset()

    # Loaders das chaves de ``derived_outputs``, dado ``get(key)`` — um
    # acessor das chaves que ESTÃO em disco. Stages que declaram
    # ``derived_outputs`` precisam implementar isto.
    def derived_loaders(
        self, get: Callable[[str], Any]
    ) -> Mapping[str, Callable[[], Any]]:
        return {}

    # Persiste os outputs deste stage em ``folder`` (uma pasta
    # exclusiva do stage). Default itera ``self.outputs``, lê cada
    # chave do ``ctx`` e escreve via ``_artifacts.write_value`` (que
    # despacha por tipo).
    #
    # Stages com requisitos especiais (ex.: anular um attr
    # não-serializável antes de salvar) podem override sem alterar
    # outros stages ou criar registry global. O conhecimento do
    # caso especial fica DENTRO do stage que tem o caso.
    def persist(self, ctx: Context, folder: Path) -> None:
        manifest = StageManifest.empty(self.name)
        fora_do_disco = self.derived_outputs | self.session_outputs
        # Salva o stage_id estável (que o Orchestrator usa em
        # STAGE_ORDER) em vez de ``self.name`` (que é o nome da
        # classe). O caller fornece o id via ``manifest.stage`` se
        # quiser sobrescrever — o Orchestrator faz isso.
        for key in self.outputs:
            if key in fora_do_disco:
                continue
            value = ctx.get(key)
            # Chaves declaradas como output que vieram None do run
            # ainda são serializadas (json null) — preserva a
            # informação "stage rodou e produziu None" vs "stage
            # nem rodou".
            entry = write_value(value, folder, key, self.joblib_compress)
            manifest.keys[key] = entry
        write_manifest(folder, manifest)
        prune_unlisted(folder, manifest)

    # Reconstrói o sub-Context emitido por este stage em ``folder``.
    # Retorna um dict[str, Any] com os outputs originais.
    #
    # Default: lê o manifest, deserializa cada chave eagerly. Stages
    # com lazy quirks (BERTopic que ainda não está totalmente
    # picklável) podem override. O ``LazyContext`` no Orchestrator
    # é construído pelo ``Orchestrator.restore_from`` em cima do
    # mapping retornado aqui — esta função produz o "snapshot" do
    # stage; quem decide eager vs lazy é o orchestrator.
    def load(self, folder: Path) -> Mapping[str, Any]:
        entradas = self._entradas_vigentes(folder)
        if entradas is None:
            return {}
        data = {key: read_value(folder, entry) for key, entry in entradas.items()}
        for key, loader in self.derived_loaders(data.__getitem__).items():
            data[key] = loader()
        return data

    # Igual a ``load`` mas retorna ``(eager_dict, lazy_loaders_dict)``
    # — útil pra construir LazyContext sem materializar todos os
    # artifacts. O default coloca TUDO em lazy. Stages podem override
    # se algumas chaves precisam vir eager (ex.: chaves leves que
    # outras chaves dependem pra serem carregadas).
    def lazy_loaders(self, folder: Path) -> Mapping[str, Callable[[], Any]]:
        entradas = self._entradas_vigentes(folder)
        if entradas is None:
            return {}
        loaders: dict[str, Callable[[], Any]] = {}
        for key, entry in entradas.items():
            # ``entry`` precisa ser capturado em closure por valor pra
            # evitar late-binding bug do loop.
            def _make_loader(e=entry):
                return lambda: read_value(folder, e)

            loaders[key] = _make_loader()
        # As derivadas leem a chave-fonte pelo loader dela, então
        # continuam lazy: nada sai do disco enquanto ninguém pedir.
        for key, loader in self.derived_loaders(lambda k: loaders[k]()).items():
            loaders[key] = loader
        return loaders

    # Entradas do manifesto em ``folder`` que o stage ainda declara como
    # saída gravada, ou None sem manifesto. Uma chave que saiu de
    # ``outputs`` (ou virou derivada ou de sessão) mas ficou no manifesto
    # de um projeto antigo não volta ao contexto: seria um valor que
    # nenhuma execução atual produziria, possivelmente defasado. O arquivo
    # some na próxima gravação do stage (``prune_unlisted``).
    def _entradas_vigentes(self, folder: Path) -> dict[str, Any] | None:
        manifest = read_manifest(folder)
        if manifest is None:
            return None
        gravadas = self.outputs - self.derived_outputs - self.session_outputs
        return {key: entry for key, entry in manifest.keys.items() if key in gravadas}


# --------------------------------------------------------------------- #
# Orchestrator: a esteira que roda os 5 stages canônicos                 #
# --------------------------------------------------------------------- #


# A ordem dos stages é a superfície pública. A API HTTP usa esses nomes
# como identificadores estáveis em ``completed_stages`` / ``current_stage``
# para que a barra de progresso do wizard continue significativa mesmo
# se as classes internas de stage forem renomeadas.
STAGE_ORDER: tuple[str, ...] = (
    "load",
    "segment",  # segmentação separada do pré-processamento
    "preprocess",
    "vectorize",
    "embed",
    "model",
)


# Levantado quando uma invocação do orquestrador não pode ser
# satisfeita — ``target`` desconhecido, stage prerequisito faltando,
# etc. Distinto de ``IATextoError`` (falha semântica do trabalho do
# stage) para que callers possam reagir às duas classes de falha
# separadamente.
class OrchestratorError(Exception):
    pass


# Runner incremental do DAG do pipeline IATexto.
#
# Construção via :meth:`from_path` (corpus fresco no disco; ``LoadStage``
# roda na primeira chamada de ``run()``).
#
# ``run(target=...)`` roda apenas os stages faltantes a partir do
# estado atual até e incluindo ``target``. Re-rodar stages completados
# re-treinaria o BERTopic em cada tick do wizard — custo de minutos
# que explicitamente evitamos.
#
# Thread safety: o orquestrador em si não mantém lock. A API HTTP
# serializa as execuções de stage via ``JobSession.lock``. Dentro
# de uma única chamada ``run()``, os stages executam sequencialmente.
class Orchestrator:
    # ------------------------------------------------------------------ #
    # Construção                                                         #
    # ------------------------------------------------------------------ #

    def __init__(self, config: IATextoConfig, nome_modelo: str) -> None:
        # Imports lazy pra quebrar o ciclo:
        # ``step_orchestration`` importa ``Stage`` deste módulo, então
        # não podemos importar os adapters concretos no topo.
        from iatexto.steps.embed.step_orchestration import EmbedStage
        from iatexto.steps.load.step_orchestration import LoadStage
        from iatexto.steps.model.step_orchestration import ModelStage
        from iatexto.steps.preprocess.step_orchestration import (
            PreprocessStage,
            SegmentStage,
        )
        from iatexto.steps.vectorize.step_orchestration import VectorizeStage

        # Stages vivem como instâncias para que subclasses / futuras
        # variantes de stage possam ser plugadas (e.g. um EmbedStage
        # com args de construtor diferentes). Callers
        # públicos devem usar :meth:`from_path` em vez de tocar
        # ``self._stages`` diretamente.
        self._config = config
        self._nome_modelo = nome_modelo
        self._stages: dict[str, Stage] = {
            "load": LoadStage(),
            "segment": SegmentStage(),
            "preprocess": PreprocessStage(),
            "vectorize": VectorizeStage(),
            "embed": EmbedStage(),
            "model": ModelStage(),
        }
        self._completed: list[str] = []
        self._ctx: Context = Context()
        # Raiz dos artifacts quando restaurado do disco (lazy). Usado por
        # ``invalidate_stages`` para re-apontar loaders de chaves
        # compartilhadas entre um stage invalidado e um preservado.
        self._artifacts_root: Path | None = None

    # Constrói um orquestrador que vai rodar o ``LoadStage`` em
    # ``input_path`` na primeira chamada de ``run()``.
    #
    # ``output_folder`` fixa onde os caches derivados do pipeline
    # (projeções UMAP, fit da AFC, tabelas de χ²) são gravados. Quem
    # chama pela API passa a pasta ``cache/`` do projeto; omitir deixa
    # o ``LoadStage`` derivar uma pasta ao lado do arquivo de entrada,
    # que é o comportamento útil fora do servidor.
    @classmethod
    def from_path(
        cls,
        *,
        input_path: str,
        config: IATextoConfig,
        nome_modelo: str,
        output_folder: str | None = None,
    ) -> Orchestrator:
        orch = cls(config=config, nome_modelo=nome_modelo)
        data: dict[str, Any] = {
            "input_path": input_path,
            "config": config,
            "nome_modelo": nome_modelo,
        }
        if output_folder is not None:
            data["output_folder"] = output_folder
        orch._ctx = Context(data)
        return orch

    # ------------------------------------------------------------------ #
    # API pública                                                        #
    # ------------------------------------------------------------------ #

    # Snapshot read-only do ``Context`` atual do pipeline. Outputs
    # dos stages se acumulam aqui conforme o orquestrador roda; é
    # daqui que consumers (API, notebook, CLI) leem o estado.
    @property
    def context(self) -> Context:
        return self._ctx

    # Configuração tipada do pipeline. Mesma instância passada em
    # :meth:`from_path` — mutações no caller são refletidas aqui.
    @property
    def config(self) -> IATextoConfig:
        return self._config

    # Identificador do backend de modelagem (``"LSA_TFIDF"``,
    # ``"BERTopic"``, ...). Usado por consumers que precisam do
    # rótulo para exibição ou export.
    @property
    def nome_modelo(self) -> str:
        return self._nome_modelo

    # Atualiza config e nome_modelo in-place sem reexecutar stages.
    #
    # PATCH /state atualiza ``session.state`` mas NÃO propaga para o
    # contexto do orquestrador — ``ctx["config"]`` fica com o valor da
    # construção original. Sem este método, re-executar um stage após
    # alterar parâmetros leria a config antiga e produziria o mesmo
    # resultado. Mutamos ``_data`` diretamente (sem ``merged_with``) para
    # não forçar a materialização de todos os loaders lazy do contexto.
    def update_config(self, config: IATextoConfig, nome_modelo: str) -> None:
        self._config = config
        self._nome_modelo = nome_modelo
        ctx = self._ctx
        if hasattr(ctx, "_data"):
            ctx._data["config"] = config
            ctx._data["nome_modelo"] = nome_modelo

    # Nomes dos stages cujos outputs já estão em :attr:`context`.
    # A ordem casa com ``STAGE_ORDER``.
    @property
    def completed_stages(self) -> list[str]:
        return list(self._completed)

    # Invalida ``stage_ids`` no estado in-memory do orquestrador:
    # remove-os de ``_completed`` E purga do contexto as chaves que
    # esses stages produzem (tanto valores eager em ``_data`` quanto
    # loaders lazy em ``_loaders``).
    #
    # Motivação: quando o
    # usuário edita uma etapa anterior, a API apaga os artifacts em
    # disco dos stages invalidados. Mas se o contexto é um
    # ``LazyContext`` restaurado do disco, os loaders desses stages
    # continuariam registrados, apontando para arquivos que acabaram de
    # ser deletados. No próximo run, ``_run_one`` chama
    # ``merged_with``, que materializa TODOS os loaders — disparando
    # ``FileNotFoundError`` num artifact que não existe mais. Purgar as
    # chaves aqui mantém disco e memória consistentes; os stages
    # anteriores (ainda válidos) preservam seus dados/loaders.
    def invalidate_stages(self, stage_ids: Iterable[str]) -> None:
        invalid = {s for s in stage_ids if s in self._stages}
        if not invalid:
            return
        self._completed = [s for s in self._completed if s not in invalid]
        ctx = self._ctx
        loaders = getattr(ctx, "_loaders", None)

        # Chaves ainda fornecidas por um stage PRESERVADO (ex.:
        # ``kwargs_processar_texto`` sai tanto do segment quanto do
        # preprocess). Mapeia chave → stage preservado mais a
        # montante que a produz, para re-apontar loaders compartilhados.
        owned_preserved: dict[str, str] = {}
        for sid in STAGE_ORDER:
            if sid in self._completed:
                for k in self._stages[sid].outputs:
                    owned_preserved.setdefault(k, sid)

        owned_invalid: set[str] = set()
        for sid in invalid:
            owned_invalid |= self._stages[sid].outputs

        for key in owned_invalid:
            if key not in owned_preserved:
                # Exclusiva dos stages invalidados → some do contexto;
                # será recomputada no próximo run.
                ctx._data.pop(key, None)
                if loaders is not None:
                    loaders.pop(key, None)
                continue
            # Compartilhada com um stage preservado. Num LazyContext o
            # loader registrado apontava para o artifact do stage
            # invalidado (last-wins no restore), que foi apagado — então
            # re-aponta para o artifact do stage preservado a montante.
            # Num Context plano (run in-memory) não há loader: mantém o
            # valor eager intacto para satisfazer o input do re-run.
            if loaders is None:
                continue
            ctx._data.pop(key, None)
            loaders.pop(key, None)
            src = owned_preserved[key]
            root = self._artifacts_root
            if root is not None:
                src_loaders = self._stages[src].lazy_loaders(root / src)
                if key in src_loaders:
                    loaders[key] = src_loaders[key]

    # Roda todo stage faltante a partir do estado atual até e
    # incluindo ``target``.
    #
    # Args:
    #     target: um de ``STAGE_ORDER``. Default ``"model"`` (roda
    #         tudo até a modelagem de tópicos).
    #
    # Returns:
    #     O :class:`Context` final depois que todo stage executou.
    #
    # Raises:
    #     OrchestratorError: se ``target`` não é um stage conhecido,
    #         ou se os inputs declarados de um stage estão faltando
    #         no contexto (o que indicaria erro de programação na
    #         cadeia de stages — não deveria ocorrer na prática
    #         porque o validador do DAG roda em tempo de construção).
    def run(self, target: str = "model") -> Context:
        if target not in STAGE_ORDER:
            raise OrchestratorError(
                f"Unknown target stage: {target!r}. Expected one of {sorted(STAGE_ORDER)}."
            )
        target_index = STAGE_ORDER.index(target)
        for stage_index, name in enumerate(STAGE_ORDER):
            if stage_index > target_index:
                break
            if name in self._completed:
                continue
            self._run_one(name)
        return self._ctx

    # Roda um único stage pelo nome. Levanta se já rodou
    # (one-shot para evitar re-treinar modelos pesados silenciosamente)
    # ou se seus prerequisitos estão faltando.
    #
    # Útil principalmente para testes; callers de produção usam
    # :meth:`run`.
    def run_one(self, name: str) -> Context:
        if name in self._completed:
            raise OrchestratorError(
                f"Stage {name!r} already completed; the orchestrator "
                "is one-shot per stage to avoid silently re-fitting "
                "heavy models. Build a new orchestrator to re-run."
            )
        if name not in self._stages:
            raise OrchestratorError(f"Unknown stage: {name!r}")
        # Garante a ordem de dependência — todo stage antes de ``name``
        # em ``STAGE_ORDER`` deve ter completado.
        target_index = STAGE_ORDER.index(name)
        for prior in STAGE_ORDER[:target_index]:
            if prior not in self._completed:
                raise OrchestratorError(
                    f"Cannot run {name!r}: prerequisite stage {prior!r} has not completed."
                )
        self._run_one(name)
        return self._ctx

    # ------------------------------------------------------------------ #
    # Internos                                                           #
    # ------------------------------------------------------------------ #

    def _run_one(self, name: str) -> None:
        stage = self._stages[name]
        # Defensivo: levanta um erro tipado se algum input declarado
        # está faltando. A lista de stages do orquestrador é fixa e
        # verificada por testes, então o erro só apareceria se um stage
        # tivesse seu ``inputs`` declarado errado.
        missing_inputs = stage.inputs - self._ctx.keys()
        if missing_inputs:
            raise OrchestratorError(
                f"Stage {name!r} missing required context keys: "
                f"{sorted(missing_inputs)}. Available: {sorted(self._ctx.keys())}"
            )
        outputs = stage.run(self._ctx)
        self._verify_outputs(stage, outputs)
        self._ctx = self._ctx.merged_with(outputs)
        self._completed.append(name)

    # ------------------------------------------------------------------ #
    # Persistência — arquivos por stage (sem pickle monolítico)          #
    # ------------------------------------------------------------------ #

    # Pra cada stage em ``completed_stages``, escreve seus outputs em
    # ``<root>/<stage_id>/``. Cada stage dona sua serialização via
    # ``Stage.persist`` — esta função só faz dispatch.
    def persist_completed(self, root: Path) -> None:
        root.mkdir(parents=True, exist_ok=True)
        for stage_id in self._completed:
            stage = self._stages[stage_id]
            stage_folder = root / stage_id
            stage.persist(self._ctx, stage_folder)
        self._artifacts_root = root
        self._soltar_transientes(self._completed)

    # Persiste um único stage. Usado após operações de refinamento
    # (fusão, outliers, labels) que só mutam o model stage — evita
    # reescrever todos os stages (embed pode ter centenas de MB).
    def persist_stage(self, stage_id: str, root: Path) -> None:
        if stage_id not in self._completed:
            return
        stage = self._stages[stage_id]
        stage_folder = root / stage_id
        stage.persist(self._ctx, stage_folder)
        self._artifacts_root = root
        self._soltar_transientes([stage_id])

    # Devolve ao disco as ``transient_outputs`` dos stages indicados,
    # agora que o artefato delas está gravado.
    def _soltar_transientes(self, stage_ids: Iterable[str]) -> None:
        transientes: set[str] = set()
        for stage_id in stage_ids:
            transientes |= self._stages[stage_id].transient_outputs
        if transientes:
            self.release_keys(transientes)

    # Restaura stages a partir de ``<root>/<stage_id>/manifest.json``.
    # Source of truth dos completed_stages = existência dos manifests.
    #
    # ``lazy=True`` (default) constrói um ``LazyContext`` onde valores
    # de stages restaurados são lidos do disco sob demanda. Stages
    # subsequentes que rodam in-memory mesclam seus outputs normalmente
    # via ``_run_one`` (que chama ``merged_with`` — força materialização
    # dos lazy se necessário).
    #
    # ``input_path`` opcional permite que stages downstream que precisem
    # do caminho do corpus original (caso o LoadStage precise rodar de
    # novo) o tenham no contexto. ``config`` + ``nome_modelo`` SEMPRE
    # entram no Context — vêm do construtor do Orchestrator, são fonte
    # da verdade e qualquer stage subsequente espera essas keys
    # presentes (sem isso, executar segment após reabrir o projeto falha
    # com "Stage 'segment' missing required context keys: ['config']").
    def restore_from(
        self,
        root: Path,
        *,
        lazy: bool = True,
        input_path: str | None = None,
        output_folder: str | None = None,
    ) -> None:
        if not root.exists():
            return
        # Memoriza a raiz pra que ``invalidate_stages`` possa re-apontar
        # loaders de chaves compartilhadas com stages preservados.
        self._artifacts_root = root
        # ``config`` + ``nome_modelo`` precisam viver no Context para que
        # stages re-executados ou novos os encontrem. O ``__init__`` cria
        # ``_ctx = Context()`` vazio; só ``from_path`` semeia esses keys
        # — restore_from precisa fazer o equivalente.
        eager_data: dict[str, Any] = dict(self._ctx._data) if hasattr(self._ctx, "_data") else {}
        eager_data.setdefault("config", self._config)
        eager_data.setdefault("nome_modelo", self._nome_modelo)
        if input_path is not None:
            eager_data.setdefault("input_path", input_path)
        # A raiz de cache é derivada da pasta do projeto, nunca lida do
        # manifesto: o valor gravado lá é o caminho que valia quando o
        # stage rodou, e ele mente em dois casos reais — projeto
        # duplicado (o caminho apontava para a pasta do projeto de
        # origem, e os caches iam parar lá) e projeto gravado no layout
        # anterior (a pasta por execução dentro de ``corpus/`` já não
        # existe). Como ``LazyContext`` dá precedência a ``_data`` sobre
        # os loaders, semear aqui neutraliza o valor persistido.
        if output_folder is not None:
            eager_data["output_folder"] = output_folder
        loaders: dict[str, Callable[[], Any]] = {}
        for stage_id in STAGE_ORDER:
            stage_folder = root / stage_id
            if not has_stage_artifacts(stage_folder):
                # Só um prefixo contíguo de stages conta como restaurado:
                # um stage a jusante de um buraco foi produzido a partir de
                # artefatos que já não existem, e restaurá-lo poria no
                # contexto um resultado sem a base que o gerou. A
                # invalidação sempre apaga do stage alterado em diante,
                # então o buraco só aparece em pasta mexida à mão.
                break
            stage = self._stages[stage_id]
            if lazy:
                stage_loaders = stage.lazy_loaders(stage_folder)
                loaders.update(stage_loaders)
            else:
                eager_data.update(stage.load(stage_folder))
            if stage_id not in self._completed:
                self._completed.append(stage_id)
        if lazy:
            self._ctx = LazyContext(eager_data, loaders)
        else:
            self._ctx = Context(eager_data)

    # ------------------------------------------------------------------ #
    # Devolução de chaves ao disco (RAM ↔ artefato)                      #
    # ------------------------------------------------------------------ #

    # Loader de cada chave que está em disco, do stage mais recente que
    # a publicou. Chaves emitidas por mais de um stage (o
    # ``kwargs_processar_texto`` replicado, por exemplo) ficam com a
    # versão do stage mais tardio, que é a que o Context tem.
    def _loaders_em_disco(self) -> dict[str, Callable[[], Any]]:
        root = self._artifacts_root
        if root is None:
            return {}
        loaders: dict[str, Callable[[], Any]] = {}
        for stage_id in STAGE_ORDER:
            if stage_id not in self._completed:
                continue
            loaders.update(self._stages[stage_id].lazy_loaders(root / stage_id))
        return loaders

    # Chaves persistidas cujo artefato passa de ``min_bytes``.
    #
    # O critério é o tamanho em disco registrado no manifesto, não uma
    # lista fixa de nomes: o que pesa depende do corpus, e uma lista
    # envelheceria a cada chave nova.
    def heavy_persisted_keys(self, min_bytes: int) -> set[str]:
        root = self._artifacts_root
        if root is None:
            return set()
        pesadas: set[str] = set()
        for stage_id in self._completed:
            manifest = read_manifest(root / stage_id)
            if manifest is None:
                continue
            for key, entry in manifest.keys.items():
                if entry.get("size_bytes", 0) >= min_bytes:
                    pesadas.add(key)
        return pesadas

    # Devolve ao disco as chaves indicadas: tira o valor materializado do
    # Context e põe no lugar um loader que relê o artefato.
    #
    # Só solta uma chave que tenha artefato correspondente — sem isso a
    # "liberação" seria perda de dado. Depois disso a chave continua
    # legível: o primeiro acesso a relê e volta a cacheá-la, exatamente
    # como num projeto reaberto do disco.
    #
    # Devolve os nomes efetivamente soltos.
    def release_keys(self, keys: Iterable[str]) -> set[str]:
        ctx = self._ctx
        data = dict(getattr(ctx, "_data", {}))
        alvo = {k for k in keys if k in data}
        if not alvo:
            return set()
        disponiveis = self._loaders_em_disco()
        soltas = alvo & disponiveis.keys()
        if not soltas:
            return set()
        loaders = dict(getattr(ctx, "_loaders", {}))
        for key in soltas:
            loaders[key] = disponiveis[key]
            data.pop(key)
        self._ctx = LazyContext(data, loaders)
        return soltas

    # Devolve ao disco tudo o que a sessão não precisa manter quente.
    #
    # Duas frentes, porque há dois lugares onde um artefato grande se
    # instala na RAM:
    #   1. as chaves do Context materializadas acima de ``min_bytes``;
    #   2. os atributos elididos que as instâncias de ``_embeddings_instance``
    #      e ``_modelo_instance`` reidrataram sob demanda — soltar a chave
    #      do Context não os alcança, porque quem os segura é o objeto.
    #
    # Nada é apagado do disco e nada fica inacessível: a primeira leitura
    # seguinte traz o valor de volta.
    #
    # Devolve os nomes soltos, com o prefixo da instância nos do caso 2.
    def release_idle(self, min_bytes: int) -> set[str]:
        soltas: set[str] = set()
        # As instâncias primeiro. Se a própria chave for solta do Context
        # logo abaixo, o objeto pode continuar vivo por uma referência de
        # fora (uma requisição em curso) e levaria os atributos junto.
        for chave in ("_embeddings_instance", "_modelo_instance"):
            instancia = getattr(self._ctx, "_data", {}).get(chave)
            soltar = getattr(instancia, "soltar_elididos", None)
            if soltar is None:
                continue
            soltas |= {f"{chave}.{nome}" for nome in soltar()}
        return soltas | set(self.release_keys(self.heavy_persisted_keys(min_bytes)))

    # Apaga os artifacts persistidos (todos os stages). Chamado quando
    # o usuário muda config significativamente e a pipeline precisa
    # rodar do zero.
    @staticmethod
    def discard_artifacts(root: Path) -> None:
        import shutil

        if root.exists():
            shutil.rmtree(root, ignore_errors=True)

    # Verifica que o stage produziu tudo que declarou no ``outputs``.
    # Chaves extras são permitidas.
    @staticmethod
    def _verify_outputs(stage: Stage, outputs: Mapping[str, Any]) -> None:
        missing = stage.outputs - set(outputs.keys())
        if missing:
            raise OrchestratorError(
                f"Stage {stage.name!r} did not produce declared outputs: {sorted(missing)}"
            )


__all__ = [
    "STAGE_ORDER",
    "Context",
    "Orchestrator",
    "OrchestratorError",
    "Stage",
    "StageError",
]
