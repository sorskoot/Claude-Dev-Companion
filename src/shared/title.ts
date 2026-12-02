export const APP_NAME = 'Claude Dev Companion'

/**
 * Window title: app name first, so it stays visible when Windows truncates the title (taskbar, Alt+Tab),
 * then the folder and branch to tell several windows apart.
 */
export function windowTitle(folder?: string, branch?: string): string {
  if (!folder) return APP_NAME
  return `${APP_NAME} - ${folder}${branch ? ` (${branch})` : ''}`
}
