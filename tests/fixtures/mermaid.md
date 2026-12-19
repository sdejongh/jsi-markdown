# Mermaid diagrams

Each section below contains one diagram type. All diagrams except the last one are valid.

## Flowchart

```mermaid
flowchart TD
    A[Start] --> B{Is the file saved?}
    B -- Yes --> C[Export]
    B -- No --> D[Save first]
    D --> C
    C --> E([Done])
```

## Sequence diagram

```mermaid
sequenceDiagram
    participant U as User
    participant E as Editor
    participant R as Renderer
    U->>E: Type markdown
    E->>R: Parse source
    R-->>E: Rendered tree
    E-->>U: Updated preview
    Note over E,R: Runs on every keystroke
```

## Class diagram

```mermaid
classDiagram
    class Document {
        +String path
        +String content
        +save() bool
    }
    class Tab {
        +int index
        +bool active
    }
    class Workspace {
        +String folder
        +openTab(path) Tab
    }
    Workspace "1" --> "*" Tab : contains
    Tab "1" --> "1" Document : shows
```

## State diagram

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Editing : keypress
    Editing --> Saving : save command
    Saving --> Idle : success
    Saving --> Error : write failed
    Error --> Editing : retry
    Idle --> [*] : quit
```

## Gantt chart

```mermaid
gantt
    title Release plan
    dateFormat YYYY-MM-DD
    section Build
    Design            :done,    d1, 2026-01-05, 5d
    Implementation    :active,  d2, after d1, 10d
    section Quality
    Testing           :         t1, after d2, 6d
    section Ship
    Release           :milestone, m1, after t1, 0d
```

## Pie chart

```mermaid
pie title Word count by section
    "Prose" : 60
    "Code" : 25
    "Tables" : 15
```

## Invalid diagram

This diagram has broken syntax on purpose and should show a readable error:

```mermaid
flowchart TD
    A --> 
    -->> B ((
    C[unclosed
```
