class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.63"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.63/dooc-darwin-arm64.tar.gz"
      sha256 "fcbc07488e528cc88188514af152a64607e8a4f42d56a4fddb6914adddd5e8a8"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.63/dooc-darwin-x64.tar.gz"
      sha256 "d88935c397a1112e3b5725114256b66a6e7d338c4cd150574c591a6c0e8ae3da"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.63/dooc-linux-arm64.tar.gz"
      sha256 "fefdc259a2bbc1bc83f085b87329dfc6dc0187cb446e1c373fe9af27b2ddb460"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.63/dooc-linux-x64.tar.gz"
      sha256 "ff5a1b4624832e586676524d1bf219862b614a30bcfafd5b0a31ff37518de19d"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
