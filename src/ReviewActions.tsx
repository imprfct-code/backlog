import { useState } from 'react'
import { Heart, MessageCircle, Send, Trash2 } from 'lucide-react'
import type { FeedReview, ReviewComment, ReviewThread } from '../shared'
import { api } from './api'
import { MoreButton } from './ui'

const date = new Intl.DateTimeFormat('en', {dateStyle: 'medium', timeStyle: 'short'})

export function ReviewActions({review, initial}: {review: FeedReview, initial?: ReviewComment[]}) {
  const [entry, setEntry] = useState(review)
  const [comments, setComments] = useState(initial)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const path = '/api/reviews/' + review.id

  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please try again.')
    } finally {
      setBusy(false)
    }
  }

  async function like() {
    setEntry(await api<FeedReview>(path + '/like', entry.liked ? 'DELETE' : 'PUT'))
  }

  async function load(older = false) {
    const before = older && comments?.at(-1)?.id
    const result = await api<ReviewThread>(path + (before ? '?before=' + before : ''))
    setEntry(result.review)
    setComments(before && comments ? [...comments, ...result.comments] : result.comments)
  }

  async function post() {
    const result = await api<ReviewThread>(path + '/comments', 'POST', {text: draft.trim()})
    setEntry(result.review)
    setComments(result.comments)
    setDraft('')
  }

  async function remove(id: number) {
    if (!window.confirm('Delete this comment?')) return
    await api(path + '/comments/' + id, 'DELETE')
    setComments(comments?.filter(comment => comment.id !== id))
    setEntry({...entry, comments: entry.comments - 1})
  }

  const heart = <><Heart size={16} fill={entry.liked ? 'currentColor' : 'none'}/>{entry.likes || 'Like'}</>
  return <div className="review-actions" aria-busy={busy}>
    <div className="row">
      {entry.mine ? <span className="row"><Heart size={16}/>{entry.likes} {entry.likes === 1 ? 'like' : 'likes'}</span>
        : entry.signedIn ? <button className="row" aria-label={entry.liked ? 'Unlike review' : 'Like review'}
          aria-pressed={entry.liked} disabled={busy} onClick={() => run(like)}>{heart}</button>
        : <a className="row" aria-label="Sign in to like this review" href="?panel=account">{heart}</a>}
      <button className="row" disabled={busy} aria-expanded={!!comments}
        onClick={() => comments ? setComments(undefined) : run(() => load())}>
        <MessageCircle size={16}/>{entry.comments || ''} {entry.comments === 1 ? 'comment' : 'Comments'}
      </button>
    </div>
    {error && <div className="error" role="alert">{error}</div>}
    {comments && <div className="review-comments">
      {entry.signedIn ? <form className="row" onSubmit={event => {
        event.preventDefault()
        if (draft.trim()) void run(post)
      }}>
        <textarea aria-label="Comment" placeholder="Write a public comment…" rows={2} maxLength={1000}
          value={draft} onChange={event => setDraft(event.target.value)} disabled={busy} required/>
        <button className="icon-btn" aria-label="Post comment" disabled={busy || !draft.trim()}><Send size={17}/></button>
      </form> : <a className="link" href="?panel=account">Sign in to comment</a>}
      {comments.map(comment => <div key={comment.id}>
        <div className="row">
          <a className="link" href={'/profile/' + comment.username} dir="auto">{comment.author}</a>
          <time dateTime={new Date(comment.createdAt).toISOString()}>{date.format(comment.createdAt)}</time>
          {comment.canDelete && <button className="icon-btn push" aria-label="Delete comment" disabled={busy}
            onClick={() => run(() => remove(comment.id))}><Trash2 size={15}/></button>}
        </div>
        <div dir="auto">{comment.text}</div>
      </div>)}
      {comments.length < entry.comments && <MoreButton items="comments" disabled={busy} onClick={() => run(() => load(true))}/>}
    </div>}
  </div>
}
