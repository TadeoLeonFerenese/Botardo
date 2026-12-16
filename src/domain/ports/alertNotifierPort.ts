export type AlertSeverity = 'INFO' | 'WARN' | 'CRITICAL';

export interface AlertEvent {
  readonly severity: AlertSeverity;
  readonly code: string;
  readonly message: string;
  readonly timestampMs: number;
}

export interface AlertNotifierPort {
  notify(alert: AlertEvent): Promise<void>;
}
