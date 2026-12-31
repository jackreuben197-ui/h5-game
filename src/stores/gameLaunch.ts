import { defineStore } from 'pinia'

interface GameLaunchState {
  visible: boolean
  url: string
}

export const useGameLaunchStore = defineStore('game-launch', {
  state: (): GameLaunchState => ({
    visible: false,
    url: '',
  }),
  actions: {
    openFallback(url: string): void {
      if (!url) {
        return
      }
      this.url = url
      this.visible = true
    },
    close(): void {
      this.visible = false
      this.url = ''
    },
  },
})
