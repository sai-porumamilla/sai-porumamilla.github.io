---
layout: case-study
project: portraits
byline: Sai Porumamilla, with Krrish Suresh and Evan Soreefan · Deep Learning final project, University of Cincinnati, Fall 2026
title: Colorizing 1800s Portraits
description: A conditional GAN that colorizes 19th-century daguerreotypes.
glance:
  - { k: Model, v: "A Pix2Pix-style conditional GAN with a pretrained ResNet-34 U-Net" }
  - { k: Result, v: "FID 28.1 → 24.7 with less than half the parameters" }
  - { k: Tested on, v: "1,000 simulated plates and 243 real daguerreotypes" }
  - { k: Built with, v: "PyTorch" }
---

[Poster](https://github.com/sai-porumamilla/Deep_Learning_Project_2026/blob/main/poster.pdf) · [Trained weights](https://github.com/sai-porumamilla/Deep_Learning_Project_2026/releases/tag/weights-v1)

![Five real daguerreotypes from the Library of Congress, colorized by every model we trained and by DDColor](images/real-plates.jpg){: width="2000" height="896"}

## The project

Photography arrived in 1839, and for the next sixty years almost every portrait was black and white. Daguerreotypes and tintypes are often the only images we have of people from that time, and the missing color makes them feel more distant than they were.

We built a model that colorizes them automatically: a Pix2Pix-style conditional GAN that looks at the lightness of a photo and predicts its color. The output keeps the original photo's lightness, so every detail of the plate stays exactly as it was and the model only adds color.

## Why 1800s portraits are hard

| Problem | Why it matters | What we did |
| --- | --- | --- |
| **The film saw color differently** | Early plates were sensitive almost only to blue light, so red lips and cheeks came out dark and skin looked rougher than it was | Simulated blue-sensitive and orthochromatic film when making training inputs |
| **The plates are damaged** | Real scans have blur, noise, fading, scratches, dust and tarnish that modern photos don't | Added random synthetic damage during training |
| **There is no ground truth** | Nobody knows what color these sitters' clothes really were | Scored models on simulated plates, and judged 243 real daguerreotypes by eye |
| **Modern training data** | Face datasets show modern clothes, makeup and hair, and skew toward lighter skin | Checked results on dark-skinned sitters and reported it as a limitation |

---

## Approach

### Making fake old photos

No real color/black-and-white pairs exist for the 1800s, so we made them. Each modern color face from FFHQ became a simulated antique plate:

1. **Film simulation.** The grayscale is computed with blue-heavy weights (before about 1873) or blue-and-green weights (orthochromatic, about 1873–1906), instead of a normal grayscale conversion.
2. **Damage.** Random blur, noise, JPEG artifacts, fading, vignetting, scratches and dust, each at a random strength.

The model sees the damaged, period-style grayscale and learns to recover the original photo's true colors.

### The model

- **Generator:** a U-Net with an ImageNet-pretrained ResNet-34 encoder (24.1M parameters), predicting the two color channels of CIELAB from the lightness channel.
- **Discriminator:** a 70×70 PatchGAN that judges realism patch by patch.
- **Losses:** adversarial + L1 + a VGG perceptual loss.
- **Full-resolution output:** color is predicted at 256×256, upsampled, and combined with the original full-resolution lightness. Color carries much less detail than lightness, so the result stays sharp.

### One upgrade at a time

We started from plain Pix2Pix and added upgrades one by one, training each as its own experiment and scoring all of them the same way on 1,000 simulated plates.

| Experiment | What changed | FID ↓ | ΔCF ↓ |
| --- | --- | --- | --- |
| baseline_blur | Pix2Pix with blur-only training (a 2021 Smithsonian project) | 30.54 | 13.40 |
| baseline_degraded | + film simulation and damage | 28.13 | 5.25 |
| resnet | + pretrained ResNet-34 encoder | 26.53 | 1.84 |
| warmup | + L1 warm-up before GAN training | 26.89 | 7.58 |
| perceptual | + VGG perceptual loss | 26.31 | **1.58** |
| fusion | + global fusion layer | 25.06 | 5.37 |
| colorfulness | + colorfulness loss | 27.25 | 3.75 |
| two_stage | perceptual, pretrained on colorful COCO images first | 28.50 | 3.25 |
| **final** | perceptual, trained for 30 epochs | **24.68** | 3.35 |

FID measures realism; ΔCF measures how far the output's colorfulness is from real photos. Lower is better for both.

---

## Results

- **Simulating the period mattered first.** Training on blue-sensitive, damaged inputs improved every metric over blur-only training.
- **The pretrained ResNet encoder was the biggest architectural win.** It lowered FID with less than half the parameters, and removed the red cast the baseline put on dark skin and dark clothing.
- **Losses trade realism against color.** The perceptual loss gave the most natural colorfulness. The colorfulness loss and COCO pretraining pushed color up but hurt realism, and COCO led to patchy, over-saturated backgrounds.
- **Lowest FID:** the perceptual configuration trained for 30 epochs, at FID 24.68 on validation and 24.39 on held-out test faces, down from 28.13 for Pix2Pix on the same data.

The most interesting finding was where the numbers and the real task disagree. On simulated plates the final model has the lowest FID, but its lead over the fusion model (24.68 to 25.06) is small enough to call a tie, and three other models match real colorfulness more closely. On real daguerreotypes, the final model and the fusion model fail in different ways: one invents more clothing color, the other tints the whole plate amber. No model can know what color a coat really was, and our metrics can't say which mistake people find more convincing.

## Limitations

- **No ground truth on real plates.** Every number comes from simulated plates. Real results were judged only by us.
- **Hand-tuned simulation.** The film weights and damage were tuned by eye against real plates.
- **One run per configuration**, so differences under about 0.5 FID are ties.
- **Small skin-tone evidence.** The real test set has few dark-skinned sitters, so the fairness claims rest on a handful of plates.

## Future work

- A blind preference study on real plates, ideally with photography historians.
- Fine-tuning on historical film stills (MHMD) so clothing and backdrops follow 1800s palettes.
- Tintypes, ambrotypes, cartes de visite and hand-colored plates in the test set.
- Predicting color at higher resolution, so jewelry and embroidery keep their color.

## My role

This was a three-person project. Krrish Suresh built the film simulation, the damage model and the Pix2Pix baseline with its training loop. Evan Soreefan made the poster. My part:

- **Data:** the FFHQ download and split, the dataset loader and Lab conversion, the fixed sample set, and the cleaned test set of 243 real Library of Congress daguerreotypes.
- **Evaluation:** the FID, colorfulness and PSNR script, the DDColor comparison, and the held-out test-split scoring.
- **Model upgrades:** the ResNet-34 encoder, L1 warm-up, perceptual and colorfulness losses, global fusion, two-stage COCO training, and the final 30-epoch model.
- **Inference and results:** full-resolution colorization, the ablation table and comparison grids, and most of the paper.

---

## Poster

[![The project poster](images/poster.jpg){: width="1600" height="1200"}](https://github.com/sai-porumamilla/Deep_Learning_Project_2026/blob/main/poster.pdf)
