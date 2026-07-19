import * as vscode from 'vscode';
import { StatePayload } from './protocol';
import { formatHours } from './time';

export class StatusBar {
  private readonly item: vscode.StatusBarItem;

  constructor() {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    this.item.name = 'Arbeitszeit';
    this.item.text = '⏱ …';
    this.item.tooltip = 'クリックして工数を記録';
    this.item.show();
  }

  setCommand(command: string): void {
    this.item.command = command;
  }

  update(state: StatePayload): void {
    const total = formatHours(state.todayTotal);
    const target = formatHours(state.targetHours);
    const done = state.todayTotal >= state.targetHours;
    this.item.text = `⏱ ${total} / ${target}h${done ? ' ✓' : ''}`;
    this.item.tooltip = 'クリックして工数を記録';
  }

  showUnavailable(): void {
    this.item.text = '⏱ 未設定';
    this.item.tooltip = 'クリックしてAPIキーを設定';
  }

  dispose(): void {
    this.item.dispose();
  }
}
