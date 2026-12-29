# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.6.0", "polars==2.2.0", "scipy==1.18.1"]
# ///

import gzip
import json
import sys
from pathlib import Path

import numpy as np
import polars as pl
from scipy.linalg import inv
from scipy.sparse import csr_matrix


def neighbors(path):
    votes = (
        pl.scan_csv(path, schema_overrides={"date": pl.Date})
        .filter(pl.col("is_recommended"))
        .group_by("user_id", "app_id")
        .agg(pl.col("date").max())
        .collect()
    )
    through = votes["date"].max().isoformat()
    games = votes.group_by("app_id").len().filter(pl.col("len") >= 175)
    games = games.sort("app_id").with_row_index("column")
    votes = votes.join(games.select("app_id", "column"), on="app_id")
    players = votes.group_by("user_id").len().filter(pl.col("len").is_between(2, 150))
    players = players.sort("user_id").with_row_index("row")
    votes = votes.join(players, on="user_id")
    rows = votes["row"].to_numpy()
    columns = votes["column"].to_numpy()
    dates = votes["date"].cast(pl.Int32).to_numpy()
    size = (len(players), len(games))
    matrix = csr_matrix((np.ones(len(votes), dtype=np.int32), (rows, columns)), shape=size)
    common = (matrix.T @ matrix).tocsr()
    common.sort_indices()

    # Weighted EASE (Steck, 2019). Halve the influence of co-likes each year
    # and reduce the influence of players who recommend many games.
    activity = (players["len"].to_numpy() - 1.0) ** -0.25
    scaled = matrix.multiply(activity[:, None]).tocsr()
    cosine = (scaled.T @ scaled).tocsr()
    cosine.sort_indices()
    norm = (cosine.diagonal() + 10) ** -0.5

    weights = activity[rows] * np.exp2((dates - dates.max()) / 730)
    weighted = csr_matrix((weights, (rows, columns)), shape=size)
    gram = (weighted.T @ weighted).toarray(order="F")
    gram.flat[::len(games) + 1] += 20
    precision = inv(gram, assume_a="pos", overwrite_a=True)
    diagonal = precision.diagonal()
    ids = games["app_id"].to_numpy()
    result = {}
    for i, app_id in enumerate(ids):
        row = slice(common.indptr[i], common.indptr[i + 1])
        other = common.indices[row]
        count = common.data[row]
        support = count / (count + 20)

        def strongest(scores):
            value = scores * support
            keep = np.flatnonzero((other != i) & (count >= 35) & (value >= 0.012))
            best = keep[np.argsort(-value[keep], kind="stable")[:12]]
            return {int(ids[other[j]]): round(1000 * value[j]) for j in best}

        # Predict the next game with EASE, but use symmetric similarity for "Like this game".
        next_game = strongest(-precision[i, other] / diagonal[other])
        similar = strongest(cosine.data[row] * norm[i] * norm[other])
        if next_game or similar:
            result[int(app_id)] = [
                (target, next_game.get(target, 0), similar.get(target, 0))
                for target in sorted(next_game.keys() | similar.keys())
            ]
    return through, result


def acclaim(path):
    votes = (
        pl.scan_csv(path, infer_schema=False)
        .filter(pl.col("review_type") == "user")
        .select("title", "date", pl.col("author").str.strip_chars().str.to_lowercase(),
                pl.col("score").cast(pl.Float64, strict=False))
        .drop_nulls()
        .filter(pl.col("author").str.len_chars() >= 2, pl.col("score").is_between(0, 100))
        .sort("date")
        .unique(["title", "author"], keep="first")
        .collect()
    )
    # Downweight one-off votes. Shrink small samples towards the overall share of 9s and 10s.
    games = (
        votes.with_columns(weight=pl.when(pl.len().over("author") >= 3).then(1.0).otherwise(0.5))
        .group_by("title")
        .agg(pl.len().alias("count"), pl.sum("weight").alias("total"),
             pl.col("weight").filter(pl.col("score") >= 90).sum().alias("loved"))
        .filter(pl.col("count") >= 25)
        .sort("title")
    )
    return {title: round(100 * (loved + 8) / (total + 20)) for title, _, total, loved in games.rows()}


if __name__ == "__main__":
    # CC0 inputs, in order:
    # https://www.kaggle.com/datasets/antonkozyriev/game-recommendations-on-steam (recommendations.csv)
    # https://www.kaggle.com/datasets/davutb/metacritic-games (games_reviews.csv)
    through, links = neighbors(sys.argv[1])
    model = {"through": through, "neighbors": links, "acclaim": acclaim(sys.argv[2])}
    data = json.dumps(model, separators=(",", ":")).encode()
    Path(__file__).with_name("recommendations.json.gz").write_bytes(gzip.compress(data, mtime=0))
