# Spec Delta

## Purpose

打通相似组中不同名改名副本的受控归档入队能力，并与 core 共享忽略规则和阈值配置。

## ADDED Requirements

### Requirement: 改名副本受控归档入队

系统 SHALL 在用户于相似组选择「保留并加入队列」时，对同组其余不同名副本生成 `archive` 类型的同步队列项，仅归档目标的 `SKILL.md` 单文件而不触碰父目录及附属文件。

#### Scenario: 改名副本进入同步队列

- **WHEN** 相似组包含 `pdf-helper` 与 `pdf-extractor` 两个不同名技能，用户点击保留 `pdf-helper`
- **THEN** 同步队列新增一条针对 `pdf-extractor/SKILL.md` 的 `archive` 条目，且此时不写入或删除任何磁盘文件
