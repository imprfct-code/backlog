import { useEffect, useRef } from 'react'
import { maxMediaBytes, mediaIds, profileMediaBytes, type ProfileSettings } from '../profile'
import { compress } from './Background'

type Pending = {file: Blob, id?: string, expires?: number}

export function useProfileMedia(username: string) {
  const files = useRef(new Map<string, Pending>())

  function clear() {
    for (const url of files.current.keys()) URL.revokeObjectURL(url)
    files.current.clear()
  }

  useEffect(() => clear, [])

  async function prepare(file: File) {
    if (!/^image\/(gif|png|jpeg|webp|avif)$/.test(file.type)) throw new Error('Choose a GIF, PNG, JPEG, WebP or AVIF image.')
    if (file.type === 'image/gif' && file.size > maxMediaBytes) throw new Error('Choose a GIF under 8 MB.')
    let blob: Blob = file
    if (file.type === 'image/avif' || file.size > maxMediaBytes) {
      const data = await compress(file)
      const bytes = Uint8Array.from(atob(data.split(',')[1]), char => char.charCodeAt(0))
      blob = new Blob([bytes], {type: 'image/jpeg'})
    }
    const url = URL.createObjectURL(blob)
    const image = new Image()
    image.src = url
    try {
      await image.decode()
      files.current.set(url, {file: blob})
      return {url, ratio: image.naturalWidth / image.naturalHeight}
    } catch {
      URL.revokeObjectURL(url)
      throw new Error('Could not open this image.')
    }
  }

  function src(id?: string) {
    if (!id) return
    return files.current.has(id) ? id : '/api/public/profiles/' + username + '/media/' + id
  }

  async function upload(settings: ProfileSettings) {
    const ids = mediaIds(settings)
    if (ids.reduce((sum, id) => sum + (files.current.get(id)?.file.size ?? 0), 0) > profileMediaBytes) {
      throw new Error('Keep profile images and GIFs under 24 MB in total.')
    }
    for (const url of ids) {
      const item = files.current.get(url)
      if (!item || (item.id && item.expires! > Date.now())) continue
      const response = await fetch('/api/profile/media', {method: 'POST', body: item.file})
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not upload image.')
      item.id = data.id
      item.expires = Date.now() + 14 * 60_000
    }
    const resolve = (id?: string) => id && (files.current.get(id)?.id ?? id)
    return {
      wallpaper: resolve(settings.wallpaper),
      blocks: settings.blocks?.map(block => ({...block, media: resolve(block.media)})),
    }
  }

  return {prepare, src, upload, clear}
}
