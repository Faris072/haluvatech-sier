package services

import (
	"image"
	"math"
)

// maxPhotoSide caps the longer side of a photo before OCR. Phone photos are
// far larger than tesseract needs, and smaller images clean up faster.
const maxPhotoSide = 2500

// bitmap marks which pixels of an image are ink.
type bitmap struct {
	w, h int
	ink  []bool
}

func (b bitmap) at(x, y int) bool { return b.ink[y*b.w+x] }

// CleanPhoto prepares a photo of a printed table for OCR: it straightens a
// tilted page, separates ink from paper per neighbourhood so shadows and
// uneven light do not swallow text, and erases the table's ruling lines,
// which otherwise make tesseract skip whole cells.
func CleanPhoto(g *image.Gray) *image.Gray {
	g = shrink(g, maxPhotoSide)
	ink := binarize(g)
	if angle := skewAngle(ink); math.Abs(angle) >= 0.1 {
		g = rotate(g, angle)
		ink = binarize(g)
	}
	eraseRules(ink)
	return ink.image()
}

func (b bitmap) image() *image.Gray {
	out := image.NewGray(image.Rect(0, 0, b.w, b.h))
	for i, dark := range b.ink {
		if dark {
			out.Pix[i] = 0
		} else {
			out.Pix[i] = 255
		}
	}
	return out
}

// shrink scales g down by averaging, so its longer side is at most limit.
func shrink(g *image.Gray, limit int) *image.Gray {
	w, h := g.Bounds().Dx(), g.Bounds().Dy()
	if max(w, h) <= limit {
		return g
	}
	scale := float64(limit) / float64(max(w, h))
	dw, dh := max(1, int(float64(w)*scale)), max(1, int(float64(h)*scale))
	out := image.NewGray(image.Rect(0, 0, dw, dh))
	for y := 0; y < dh; y++ {
		y0, y1 := y*h/dh, max(y*h/dh+1, (y+1)*h/dh)
		for x := 0; x < dw; x++ {
			x0, x1 := x*w/dw, max(x*w/dw+1, (x+1)*w/dw)
			sum, n := 0, 0
			for sy := y0; sy < y1; sy++ {
				row := sy * g.Stride
				for sx := x0; sx < x1; sx++ {
					sum += int(g.Pix[row+sx])
					n++
				}
			}
			out.Pix[y*out.Stride+x] = uint8(sum / n)
		}
	}
	return out
}

// binarize marks a pixel as ink when it is clearly darker than the average
// of its neighbourhood, which copes with lighting that varies across a photo.
func binarize(g *image.Gray) bitmap {
	w, h := g.Bounds().Dx(), g.Bounds().Dy()
	sums := make([]uint32, (w+1)*(h+1))
	for y := 0; y < h; y++ {
		var row uint32
		for x := 0; x < w; x++ {
			row += uint32(g.Pix[y*g.Stride+x])
			sums[(y+1)*(w+1)+x+1] = sums[y*(w+1)+x+1] + row
		}
	}

	r := max(8, max(w, h)/60)
	b := bitmap{w: w, h: h, ink: make([]bool, w*h)}
	for y := 0; y < h; y++ {
		y0, y1 := max(0, y-r), min(h, y+r+1)
		for x := 0; x < w; x++ {
			x0, x1 := max(0, x-r), min(w, x+r+1)
			sum := int(sums[y1*(w+1)+x1]) - int(sums[y0*(w+1)+x1]) - int(sums[y1*(w+1)+x0]) + int(sums[y0*(w+1)+x0])
			n := (x1 - x0) * (y1 - y0)
			p := int(g.Pix[y*g.Stride+x])
			mean := sum / n
			b.ink[y*w+x] = p*100 < mean*85 && mean-p > 12
		}
	}
	return b
}

// skewAngle estimates, in degrees, how far text lines tilt from horizontal:
// at the right angle, ink piles up into a few sharp rows.
func skewAngle(b bitmap) float64 {
	type point struct{ x, y float64 }
	var points []point
	step := max(1, int(math.Sqrt(float64(b.w*b.h)/250000)))
	for y := 0; y < b.h; y += step {
		for x := 0; x < b.w; x += step {
			if b.at(x, y) {
				points = append(points, point{float64(x), float64(y)})
			}
		}
	}
	if len(points) == 0 {
		return 0
	}

	score := func(deg float64) float64 {
		t := math.Tan(deg * math.Pi / 180)
		rows := make(map[int]int)
		for _, p := range points {
			rows[int(math.Round((p.y-p.x*t)/float64(step)))]++
		}
		total := 0.0
		for _, n := range rows {
			total += float64(n) * float64(n)
		}
		return total
	}

	best, bestScore := 0.0, score(0)
	for deg := -5.0; deg <= 5.0; deg += 0.2 {
		if s := score(deg); s > bestScore {
			best, bestScore = deg, s
		}
	}
	return best
}

// rotate turns g so that lines tilted by deg degrees become horizontal,
// filling uncovered corners with white.
func rotate(g *image.Gray, deg float64) *image.Gray {
	w, h := g.Bounds().Dx(), g.Bounds().Dy()
	sin, cos := math.Sincos(deg * math.Pi / 180)
	cx, cy := float64(w)/2, float64(h)/2
	out := image.NewGray(image.Rect(0, 0, w, h))

	pixel := func(x, y int) float64 {
		if x < 0 || y < 0 || x >= w || y >= h {
			return 255
		}
		return float64(g.Pix[y*g.Stride+x])
	}
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			dx, dy := float64(x)-cx, float64(y)-cy
			sx, sy := cx+dx*cos-dy*sin, cy+dx*sin+dy*cos
			x0, y0 := int(math.Floor(sx)), int(math.Floor(sy))
			fx, fy := sx-float64(x0), sy-float64(y0)
			top := pixel(x0, y0)*(1-fx) + pixel(x0+1, y0)*fx
			bottom := pixel(x0, y0+1)*(1-fx) + pixel(x0+1, y0+1)*fx
			out.Pix[y*out.Stride+x] = uint8(top*(1-fy) + bottom*fy)
		}
	}
	return out
}

// eraseRules removes long straight runs of ink: table borders span many
// characters, while strokes of letters are short.
func eraseRules(b bitmap) {
	minH := max(40, b.w/10)
	minV := max(40, b.h/15)
	rule := make([]bool, len(b.ink))

	for y := 0; y < b.h; y++ {
		for x := 0; x < b.w; {
			end := x
			for end < b.w && b.at(end, y) {
				end++
			}
			if end-x >= minH {
				for i := x; i < end; i++ {
					rule[y*b.w+i] = true
				}
			}
			x = end + 1
		}
	}
	for x := 0; x < b.w; x++ {
		for y := 0; y < b.h; {
			end := y
			for end < b.h && b.at(x, end) {
				end++
			}
			if end-y >= minV {
				for i := y; i < end; i++ {
					rule[i*b.w+x] = true
				}
			}
			y = end + 1
		}
	}

	// Also clear the soft edge pixels beside each rule.
	for y := 0; y < b.h; y++ {
		for x := 0; x < b.w; x++ {
			if !rule[y*b.w+x] {
				continue
			}
			for _, d := range [][2]int{{0, 0}, {1, 0}, {-1, 0}, {0, 1}, {0, -1}} {
				nx, ny := x+d[0], y+d[1]
				if nx >= 0 && ny >= 0 && nx < b.w && ny < b.h {
					b.ink[ny*b.w+nx] = false
				}
			}
		}
	}
}
