---
trigger: always_on
---

# Regra 05 — Orientação a Objetos, SOLID, Clean Code e Confirmação Obrigatória de Exclusão

## 1. Engenharia Orientada a Objetos (OOP), SOLID e Clean Code
Todo código novo ou refatorado no backend (Python/Django) e no frontend (TypeScript/Next.js) deve priorizar **Programação Orientada a Objetos (OOP)**, **Princípios SOLID** e **Clean Code**:
- **S — Single Responsibility Principle (Responsabilidade Única):** Cada classe, entidade de domínio, serviço, *value object* ou componente visual deve ter uma única razão para mudar. Evite componentes ou funções monolíticas que misturam regras de domínio, formatação, I/O e apresentação.
- **O — Open/Closed Principle (Aberto/Fechado):** Modele objetos de valor, descritores, estratégias e validadores abertos para extensão (novos tipos de etapas, documentos, regras de edital ou confirmações) sem exigir cadeias frágeis de `if/else` espalhadas pelas telas.
- **L — Liskov Substitution Principle (Substituição de Liskov):** Subclasses e implementações de contratos/interfaces (ex.: modelos que herdam `SoftArchiveAuditModel` ou adaptadores de storage) devem honrar integralmente os invariantes da classe base.
- **I — Interface Segregation Principle (Segregação de Interfaces):** Defina contratos, *schemas* Pydantic/Ninja e `props` TypeScript enxutos e específicos para cada caso de uso, sem forçar consumidores a depender de campos que não utilizam.
- **D — Dependency Inversion Principle (Inversão de Dependência):** Regras de negócio de alto nível devem depender de abstrações/serviços de domínio bem definidos (ex.: serviços transacionais de revisão, extratores e storages), nunca de detalhes acoplados da camada HTTP ou DOM.
- **Clean Code:** Nomes expressivos e ubíquos ao domínio jurídico de concursos públicos, métodos curtos e coesos, eliminação de duplicação (DRY), zero *magic numbers*/estilos repetitivos avulsos e tipagem estrita.

## 2. Confirmação Explícita Obrigatória em Toda Ação de Deletar, Remover ou Arquivar
- **Proibição de remoção silenciosa/imediata:** Nenhuma ação destrutiva, de exclusão, remoção de item em lista ou arquivamento na interface pode ser executada diretamente no primeiro clique.
- **Pergunta de confirmação + exibição clara do alvo:** Toda ação de deletar/remover/arquivar **deve obrigatoriamente** abrir um diálogo acessível (`role="alertdialog"`, `aria-modal="true"`) perguntando se o usuário realmente deseja executar a ação e **exibindo explicitamente os dados do item que será apagado/removido/arquivado** (tipo do registro, código/identificador, nome/descrição e resumo dos dados afetados), com foco seguro na opção de cancelar.
