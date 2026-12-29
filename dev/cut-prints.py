"""Cuts single prints out of the photo of the wall into one sprite (7 x 3 cells of 180 px)."""
import os
from PIL import Image
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'docs', 'media')
src = Image.open(os.path.join(D, 'building-the-wall.jpg')).convert('RGB')
Q = [  # corners: top left, top right, bottom right, bottom left
 (548,607,630,609,629,672,546,670),(478,695,553,700,549,763,474,757),(728,318,828,312,824,384,726,392),
 (570,352,628,345,622,441,567,448),(630,338,719,331,715,400,627,405),(712,806,815,817,811,890,708,883),
 (582,460,632,459,630,555,578,558),(530,455,581,453,580,546,529,547),(631,506,720,506,719,571,629,573),
 (211,342,264,338,262,391,209,394),(338,42,400,25,399,78,341,95),(383,1072,435,1085,427,1180,376,1166),
 (398,748,467,750,465,809,397,806),(646,139,733,123,731,187,643,208),(607,216,692,203,690,270,606,280),
 (685,862,748,876,745,945,683,930),(650,925,714,935,708,1030,646,1021),(291,896,353,899,350,960,288,955),
 (713,68,812,60,801,125,711,127),(713,703,777,715,757,806,703,804),(601,920,650,930,645,1017,597,1011)]
out = Image.new('RGB', (1260, 540), 'white'); shapes = []
for i, q in enumerate(Q):
    tl, tr, br, bl = [(q[k], q[k+1]) for k in (0, 2, 4, 6)]
    mx, my = sum(q[::2])/4, sum(q[1::2])/4   # pull the corners in a little: no wall at the edges
    tl, tr, br, bl = [(x+(mx-x)*.09, y+(my-y)*.09) for x, y in (tl, tr, br, bl)]
    w, h = tr[0]-tl[0], bl[1]-tl[1]
    size = (180, 126) if w > h*1.12 else (126, 180) if h > w*1.12 else (150, 150)
    p = src.transform(size, Image.QUAD, (*tl, *bl, *br, *tr), Image.BICUBIC)
    out.paste(p, (i % 7*180, i//7*180)); shapes.append('lps'[[180,126,150].index(size[0])])
out.save(os.path.join(D, 'prints.jpg'), quality=84)
print(''.join(shapes))
